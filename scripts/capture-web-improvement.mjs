import fs from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";

import { createHarness } from "./fe07-r1-helpers.mjs";

const phase = process.argv[2] ?? "after";
const baseUrl = process.env.SYMPOSIUM_URL ?? "http://localhost:3100";
const shotDir = path.resolve("docs/screenshots/web-improvement", phase);
fs.mkdirSync(shotDir, { recursive: true });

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

const browser = await chromium.launch({ channel: "chrome", headless: true });
const harness = createHarness(browser, baseUrl, shotDir);

try {
  for (const theme of THEMES) {
    const { context, page } = await harness.freshPage(`web-${phase}-${theme}`, {
      viewport: { width: 1600, height: 1000 },
    });
    await context.addCookies([
      { name: "symposium_intro_seen", value: "1", url: baseUrl },
    ]);
    await context.addInitScript((value) => {
      window.localStorage.setItem("symposium.theme.v1", value);
    }, theme);
    await harness.gotoPlayground(page);
    await harness.switchView(page, "Web");
    await page.locator('[data-testid="web-graph-surface"]').waitFor({ timeout: 15_000 });
    await page.waitForFunction(
      () => document.documentElement.dataset.theme === window.localStorage.getItem("symposium.theme.v1"),
    );
    await page.waitForTimeout(650);
    await page.screenshot({
      path: path.join(shotDir, `web-${theme}.png`),
    });

    if (theme === "obsidian") {
      const node = page.locator(".web-graph-node-group").nth(6);
      await node.hover();
      await page.waitForTimeout(260);
      await page.screenshot({
        path: path.join(shotDir, "web-obsidian-hover.png"),
      });
      await node.locator(".web-graph-node-hit").click({ force: true });
      await page.waitForTimeout(300);
      await page.screenshot({
        path: path.join(shotDir, "web-obsidian-selected.png"),
      });
      await page.keyboard.press("Escape");
    }
    if (theme === "ember") {
      const node = page.locator(".web-graph-node-group").nth(6);
      await node.locator(".web-graph-node-hit").click({ force: true });
      await page.waitForTimeout(300);
      await page.screenshot({
        path: path.join(shotDir, "web-ember-selected.png"),
      });
      await page.keyboard.press("Escape");
    }
    if (theme === "pearl") {
      const node = page.locator(".web-graph-node-group").nth(6);
      await node.locator(".web-graph-node-hit").click({ force: true });
      await page.waitForTimeout(300);
      await page.screenshot({
        path: path.join(shotDir, "web-pearl-selected.png"),
      });
      await page.keyboard.press("Escape");
    }

    const meta = await page.evaluate(() => {
      const nodes = [...document.querySelectorAll(".web-graph-node-group")];
      const positions = nodes.map((node) => {
        const match = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(
          node.getAttribute("transform") ?? "",
        );
        return {
          id: node.getAttribute("data-web-node-id"),
          x: match ? Number(match[1]) : 0,
          y: match ? Number(match[2]) : 0,
        };
      });
      const nearest = positions
        .map((position, index) => {
          let best = Infinity;
          for (let other = 0; other < positions.length; other += 1) {
            if (other === index) continue;
            best = Math.min(
              best,
              Math.hypot(
                positions[other].x - position.x,
                positions[other].y - position.y,
              ),
            );
          }
          return best;
        })
        .filter((value) => Number.isFinite(value));
      return {
        theme: document.documentElement.dataset.theme,
        nodes: nodes.length,
        edges: document.querySelectorAll(".web-graph-edge").length,
        labels: [...document.querySelectorAll(".web-graph-label")].filter(
          (label) => label.getAttribute("opacity") !== "0",
        ).length,
        minNodeDistance: Math.round(Math.min(...nearest) * 10) / 10,
        medianNodeDistance:
          Math.round(
            [...nearest].sort((a, b) => a - b)[Math.floor(nearest.length / 2)] * 10,
          ) / 10,
      };
    });
    console.log(`CAPTURE ${phase} ${theme}`, JSON.stringify(meta));
    await context.close();
  }
  if (harness.consoleErrors.length > 0) {
    console.error("Console errors:", harness.consoleErrors);
    process.exitCode = 1;
  }
} finally {
  await browser.close();
}
