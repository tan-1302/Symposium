import path from "node:path";
import fs from "node:fs";
import { chromium } from "@playwright/test";

const baseUrl = process.env.SYMPOSIUM_URL ?? "http://localhost:3100";
const outDir = path.resolve(
  process.env.UI_REDESIGN_SHOT_DIR ??
    "../Symposium-Verification-Evidence/ui-redesign/after",
);
fs.mkdirSync(outDir, { recursive: true });

const THEME_KEY = "symposium.theme.v1";
const INTRO_COOKIE = "symposium_intro_seen";
const LOCKED_OBSERVATION = "10000000-0000-4000-8000-000000000001";
const THEMES = [
  "obsidian",
  "pearl",
  "sand",
  "ember",
  "glacier",
  "oxford",
  "rose",
  "abyss",
  "saffron",
];
const MANIFEST = [];
const FAILURES = [];

const browser = await chromium.launch({ channel: "chrome", headless: true });

async function newPage({
  theme = "obsidian",
  viewport = { width: 1440, height: 900 },
  introSeen = true,
  hasTouch = false,
  isMobile = false,
} = {}) {
  const context = await browser.newContext({
    viewport,
    hasTouch,
    isMobile,
  });
  await context.addInitScript(
    ({ key, value }) => {
      try {
        if (window.localStorage.getItem(key) === null) {
          window.localStorage.setItem(key, value);
        }
      } catch {
        // ignore
      }
    },
    { key: THEME_KEY, value: theme },
  );
  if (introSeen) {
    await context.addCookies([
      { name: INTRO_COOKIE, value: "1", url: baseUrl },
    ]);
  }
  const page = await context.newPage();
  page.on("pageerror", (error) =>
    FAILURES.push(`pageerror: ${error.message}`),
  );
  return { context, page };
}

async function shot(page, name) {
  await page.waitForTimeout(550);
  const filePath = path.join(outDir, `${name}.png`);
  await page.screenshot({ path: filePath });
  MANIFEST.push(`${name}.png`);
  console.log("SHOT", name);
}

async function setTheme(page, theme, wait = 480) {
  await page.evaluate(
    ({ key, value }) => {
      window.localStorage.setItem(key, value);
      document.documentElement.dataset.theme = value;
    },
    { key: THEME_KEY, value: theme },
  );
  await page.waitForTimeout(wait);
}

async function signOut(page) {
  await page.goto(`${baseUrl}/login`, { waitUntil: "networkidle" });
  await page.waitForTimeout(600);
  if (
    await page
      .getByTestId("login-sign-out")
      .isVisible()
      .catch(() => false)
  ) {
    await page.getByTestId("login-sign-out").click();
    await page.waitForTimeout(600);
  }
}

async function section(name, run) {
  try {
    await run();
  } catch (error) {
    FAILURES.push(`${name}: ${error.message}`);
    console.error(`SECTION FAILED ${name}: ${error.message}`);
  }
}

// 1. Introduction â€” all nine themes
await section("intro", async () => {
  const { context, page } = await newPage({
    theme: "obsidian",
    viewport: { width: 1440, height: 900 },
    introSeen: false,
  });
  await page.goto(`${baseUrl}/intro`, { waitUntil: "networkidle" });
  for (const theme of THEMES) {
    await setTheme(page, theme);
    await shot(page, `intro-${theme}`);
  }
  await context.close();
});

// 2. Authentication
await section("auth", async () => {
  for (const theme of ["obsidian", "pearl", "ember", "abyss"]) {
    const { context, page } = await newPage({ theme });
    await signOut(page);
    await shot(page, `login-${theme}`);
    await context.close();
  }
  const { context, page } = await newPage({ theme: "glacier" });
  await signOut(page);
  await page.goto(`${baseUrl}/register`, { waitUntil: "networkidle" });
  await shot(page, "register-glacier");
  await context.close();
});

// 3. Home â€” all nine themes, sidebar modes on Obsidian
await section("home-themes", async () => {
  for (const theme of THEMES) {
    const { context, page } = await newPage({ theme });
    await page.goto(`${baseUrl}/home`, { waitUntil: "networkidle" });
    await page
      .getByRole("heading", { level: 1, name: /^Welcome back/ })
      .waitFor({ timeout: 20_000 });
    await page.waitForTimeout(600);
    await shot(page, `home-${theme}`);
    await context.close();
  }
});

await section("home-details", async () => {
  const { context, page } = await newPage({ theme: "obsidian" });
  await page.goto(`${baseUrl}/home`, { waitUntil: "networkidle" });
  await page
    .getByRole("heading", { level: 1, name: /^Welcome back/ })
    .waitFor({ timeout: 20_000 });
  await page.waitForTimeout(700);
  await shot(page, "sidebar-expanded-home-obsidian");
  await page.getByRole("button", { name: "Collapse sidebar" }).click();
  await page.waitForTimeout(600);
  await shot(page, "sidebar-compact-home-obsidian");
  await page.getByRole("button", { name: "Expand sidebar" }).click();
  await page.waitForTimeout(600);
  await page.locator('[data-testid="home-scroll"]').evaluate((element) => {
    element.scrollTop = element.scrollHeight * 0.5;
  });
  await shot(page, "home-obsidian-mid");
  await page.locator('[data-testid="home-scroll"]').evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  await shot(page, "home-obsidian-end");
  await setTheme(page, "ember");
  await page.locator('[data-testid="home-scroll"]').evaluate((element) => {
    element.scrollTop = 0;
  });
  await shot(page, "home-ember-hero");
  await context.close();
});

// 4. Settings, Profile, Notes, Checklists, Collections
await section("workspace-pages", async () => {
  const { context, page } = await newPage({ theme: "obsidian" });
  await page.goto(`${baseUrl}/settings`, { waitUntil: "networkidle" });
  await page.getByTestId("settings-scroll").waitFor({ timeout: 15_000 });
  await page.waitForTimeout(600);
  await shot(page, "settings-obsidian-top");
  await page.getByTestId("settings-scroll").evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  await shot(page, "settings-obsidian-bottom");
  await context.close();
});

await section("profile", async () => {
  for (const theme of ["obsidian", "oxford", "glacier"]) {
    const { context, page } = await newPage({ theme });
    await page.goto(`${baseUrl}/profile`, { waitUntil: "networkidle" });
    await page.getByTestId("profile-scroll").waitFor({ timeout: 15_000 });
    await page.waitForTimeout(700);
    await shot(page, `profile-${theme}`);
    if (theme === "obsidian") {
      await page.getByTestId("profile-scroll").evaluate((element) => {
        element.scrollTop = element.scrollHeight;
      });
      await shot(page, "profile-obsidian-bottom");
    }
    await context.close();
  }
});

await section("notes-checklists-collections", async () => {
  for (const theme of ["obsidian", "rose", "abyss"]) {
    const { context, page } = await newPage({ theme });
    await page.goto(`${baseUrl}/notes`, { waitUntil: "networkidle" });
    await page.waitForTimeout(700);
    await shot(page, `notes-${theme}`);
    if (theme === "obsidian") {
      await page.getByRole("tab", { name: "Collections" }).click();
      await page.waitForTimeout(700);
      await shot(page, "collections-obsidian");
    }
    await page.goto(`${baseUrl}/checklist`, { waitUntil: "networkidle" });
    await page.waitForTimeout(700);
    await shot(page, `checklist-${theme}`);
    await context.close();
  }
  const { context, page } = await newPage({ theme: "saffron" });
  await page.goto(`${baseUrl}/checklist`, { waitUntil: "networkidle" });
  await page.waitForTimeout(700);
  await shot(page, "checklist-saffron");
  await context.close();
});

// 5. Playground â€” Canvas, Focus, Cluster, Sphere, Web (all accent themes)
await section("playground", async () => {
  const { context, page } = await newPage({ theme: "obsidian" });
  await page.goto(`${baseUrl}/playground`, { waitUntil: "networkidle" });
  await page.locator('[aria-label="Graph counts"]').waitFor({ timeout: 15_000 });
  await page.waitForTimeout(1100);
  await shot(page, "playground-canvas-obsidian");

  const viewButton = (name) =>
    page
      .locator('[aria-label="Graph view"]')
      .getByRole("button", { name, exact: true });

  await viewButton("Focus").click();
  await page.getByTestId("focus-view-bar").waitFor({ timeout: 10_000 });
  await page.waitForTimeout(700);
  await shot(page, "playground-focus-obsidian");

  await viewButton("Cluster").click();
  await page.getByTestId("cluster-view-bar").waitFor({ timeout: 10_000 });
  await page.waitForTimeout(700);
  await shot(page, "playground-cluster-obsidian");

  await viewButton("Sphere").click();
  await page.getByTestId("sphere-view-bar").waitFor({ timeout: 10_000 });
  await page.waitForTimeout(700);
  await shot(page, "playground-sphere-obsidian");

  await viewButton("Canvas").click();
  await page.locator('[aria-label="Graph counts"]').waitFor({ timeout: 15_000 });
  await page.waitForTimeout(800);
  await setTheme(page, "ember");
  await shot(page, "playground-canvas-ember");
  await setTheme(page, "glacier");
  await shot(page, "playground-canvas-glacier");

  await setTheme(page, "obsidian");
  await viewButton("Web").click();
  await page.locator('[data-testid="web-graph-surface"]').waitFor({ timeout: 10_000 });
  await page.waitForFunction(
    () => document.querySelectorAll("[data-web-node-id]").length > 0,
  );
  await page.waitForTimeout(700); // settle initial fit

  // Hover the most isolated connected node for a genuine hover capture.
  const hoverPoint = await page.evaluate(() => {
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
  if (hoverPoint) {
    await page.mouse.move(hoverPoint.x, hoverPoint.y);
    await page.waitForTimeout(260);
    await shot(page, "playground-web-hover-obsidian");
    await page.mouse.down();
    await page.mouse.up();
    await page.waitForTimeout(240);
    await shot(page, "playground-web-selected-obsidian");
  } else {
    await shot(page, "playground-web-obsidian");
  }

  await setTheme(page, "ember");
  await shot(page, "playground-web-ember");
  if (hoverPoint) {
    // Hover state remains; capture the selected path with Ember accents.
    await page.mouse.move(320, 880);
    await page.waitForTimeout(220);
    await page.mouse.move(hoverPoint.x, hoverPoint.y);
    await page.waitForTimeout(240);
    await shot(page, "playground-web-selected-ember");
  }
  await setTheme(page, "oxford");
  await shot(page, "playground-web-oxford");
  await setTheme(page, "abyss");
  await shot(page, "playground-web-abyss");
  await context.close();
});

// 6. Research workspace â€” Stage 1, personal research, Stage 2 locked/revealed
await section("research", async () => {
  const { context, page } = await newPage({ theme: "obsidian" });
  await page.goto(`${baseUrl}/observations/${LOCKED_OBSERVATION}`, {
    waitUntil: "networkidle",
  });
  await page.getByTestId("observation-workspace").waitFor({ timeout: 20_000 });
  await page.waitForTimeout(1100);
  await shot(page, "research-stage1-obsidian");

  await page.evaluate(() => {
    const region = document.querySelector(
      '[data-testid="observation-workspace"] [data-scroll-region]',
    );
    const target = document.getElementById("stage-1");
    if (region && target) {
      region.scrollTop = Math.max(0, (target).offsetTop - 140);
    }
  });
  await page.waitForTimeout(500);
  await shot(page, "research-stage1-section-obsidian");

  await page.evaluate(() => {
    const region = document.querySelector(
      '[data-testid="observation-workspace"] [data-scroll-region]',
    );
    const target = document.getElementById("personal-research");
    if (region && target) {
      region.scrollTop = Math.max(0, (target).offsetTop - 140);
    }
  });
  await page.waitForTimeout(500);
  await shot(page, "research-personal-obsidian");

  await page.getByTestId("stage2-locked").scrollIntoViewIfNeeded();
  await page.waitForTimeout(450);
  await shot(page, "research-stage2-locked-obsidian");

  await page.getByRole("button", { name: "Reveal Stage 2" }).click();
  await page.getByTestId("reveal-stage2-confirm").waitFor({ timeout: 10_000 });
  await shot(page, "research-stage2-reveal-dialog");
  await page.getByTestId("reveal-stage2-confirm").click();
  await page.getByTestId("stage2-revealed").waitFor({ timeout: 15_000 });
  await page.waitForTimeout(700);
  await page.getByTestId("stage2-revealed").scrollIntoViewIfNeeded();
  await shot(page, "research-stage2-revealed-obsidian");

  await page.evaluate(() => {
    const region = document.querySelector(
      '[data-testid="observation-workspace"] [data-scroll-region]',
    );
    if (region) region.scrollTop = 0;
  });
  await setTheme(page, "oxford");
  await shot(page, "research-stage1-oxford");
  await setTheme(page, "glacier");
  await shot(page, "research-stage1-glacier");
  await context.close();
});

// 7. Admin
await section("admin", async () => {
  const { context, page } = await newPage({ theme: "obsidian" });
  await page.goto(`${baseUrl}/home`, { waitUntil: "networkidle" });
  await signOut(page);
  await page.getByTestId("login-demo-account-morgan.admin").waitFor({ timeout: 15_000 });
  await page.getByTestId("login-demo-account-morgan.admin").click();
  await page.waitForTimeout(1000);
  await page.goto(`${baseUrl}/admin`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1100);
  await shot(page, "admin-obsidian");
  await context.close();
});

// 8. Mobile layouts (390 x 844)
await section("mobile", async () => {
  const { context, page } = await newPage({
    theme: "obsidian",
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  await page.goto(`${baseUrl}/home`, { waitUntil: "networkidle" });
  await page
    .getByRole("heading", { level: 1, name: /^Welcome back/ })
    .waitFor({ timeout: 20_000 });
  await page.waitForTimeout(700);
  await shot(page, "mobile-home-obsidian");
  await page.getByRole("button", { name: "Open navigation" }).click();
  await page.getByRole("dialog").waitFor({ timeout: 5_000 });
  await page.getByRole("dialog").getByRole("button", { name: "Abyss theme" }).click();
  await page.waitForTimeout(420);
  await shot(page, "mobile-navigation-abyss");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);
  await page.goto(`${baseUrl}/notes`, { waitUntil: "networkidle" });
  await page.waitForTimeout(700);
  await shot(page, "mobile-notes-abyss");
  await page.goto(`${baseUrl}/checklist`, { waitUntil: "networkidle" });
  await page.waitForTimeout(700);
  await shot(page, "mobile-checklist-abyss");
  await page.goto(`${baseUrl}/playground`, { waitUntil: "networkidle" });
  await page.locator('[aria-label="Graph counts"]').waitFor({ timeout: 15_000 });
  await page.waitForTimeout(900);
  await shot(page, "mobile-playground-canvas-abyss");
  const mobileViewSelect = page.locator("select").filter({ has: page.locator('option[value="web"]') });
  if (await mobileViewSelect.count()) {
    await mobileViewSelect.selectOption("web");
  } else {
    await page.evaluate(() => {
      const select = [...document.querySelectorAll("select")].find((element) =>
        [...element.options].some((option) => option.value === "web"),
      );
      if (select) {
        select.value = "web";
        select.dispatchEvent(new Event("change", { bubbles: true }));
      }
    });
  }
  await page.waitForTimeout(900);
  await shot(page, "mobile-playground-web-abyss");
  await page.goto(`${baseUrl}/profile`, { waitUntil: "networkidle" });
  await page.getByTestId("profile-scroll").waitFor({ timeout: 15_000 });
  await page.waitForTimeout(700);
  await shot(page, "mobile-profile-abyss");
  await page.goto(`${baseUrl}/settings`, { waitUntil: "networkidle" });
  await page.getByTestId("settings-scroll").waitFor({ timeout: 15_000 });
  await page.waitForTimeout(700);
  await shot(page, "mobile-settings-abyss");
  await context.close();

  const mobileIntro = await newPage({
    theme: "pearl",
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    introSeen: false,
  });
  await mobileIntro.page.goto(`${baseUrl}/intro`, { waitUntil: "networkidle" });
  await shot(mobileIntro.page, "mobile-intro-pearl");
  await mobileIntro.context.close();

  const mobileAuth = await newPage({
    theme: "ember",
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  await signOut(mobileAuth.page);
  await shot(mobileAuth.page, "mobile-login-ember");
  await mobileAuth.context.close();
});

fs.writeFileSync(
  path.join(outDir, "manifest.json"),
  JSON.stringify(
    {
      capturedAt: new Date().toISOString(),
      baseUrl,
      shots: MANIFEST,
      failures: FAILURES,
    },
    null,
    2,
  ),
);
await browser.close();
console.log(
  `DONE ${MANIFEST.length} screenshots -> ${outDir}; failures: ${FAILURES.length ? FAILURES.join(" | ") : "none"}`,
);

