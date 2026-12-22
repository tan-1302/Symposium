import { chromium } from "@playwright/test";
import {
  IDS,
  WORKLOAD_SPECS,
  createHarness,
  seedWorkloadGraph,
  mergeCachedPages,
  expectedCanvasProjection,
} from "./fe07-r1-helpers.mjs";

const browser = await chromium.launch({ channel: "chrome", headless: true });
const harness = createHarness(browser, "http://localhost:3100", "docs/screenshots/fe-07-r1");
const { page, context } = await harness.freshPage("debug");
await harness.gotoPlayground(page);
await seedWorkloadGraph(page, WORKLOAD_SPECS[100], { workspaceId: IDS.workspaceB, userId: IDS.userB });
await harness.switchSession(page, "Rowan");
await page.waitForTimeout(1200);
let entry = await harness.graphCacheEntry(page, IDS.workspaceB, IDS.userB, "canvas");
let merged = mergeCachedPages(entry.data.pages);
console.log("before fit", await page.evaluate(() => ({
  nodes: document.querySelectorAll(".react-flow__node").length,
  edges: document.querySelectorAll(".react-flow__edge").length,
  minimap: document.querySelectorAll(".react-flow__minimap-node").length,
  transform: getComputedStyle(document.querySelector(".react-flow__viewport")).transform,
})), merged.projection);
await page.getByRole("button", { name: "Fit graph to screen" }).click();
await page.waitForTimeout(1200);
console.log("after fit", await page.evaluate(() => ({
  nodes: document.querySelectorAll(".react-flow__node").length,
  edges: document.querySelectorAll(".react-flow__edge").length,
  minimap: document.querySelectorAll(".react-flow__minimap-node").length,
  nodeIds: [...document.querySelectorAll(".react-flow__node")].map(n=>n.getAttribute("data-id")),
  edgeIds: [...document.querySelectorAll(".react-flow__edge")].map(n=>n.getAttribute("data-id")),
  transform: getComputedStyle(document.querySelector(".react-flow__viewport")).transform,
})), merged.projection);
// load rest
for (let i = 0; i < 5; i++) {
  const status = await page.evaluate(() => {
    const el = document.querySelector('[data-testid="graph-page-status"]');
    return { has: el.getAttribute("data-has-next-page") === "true", loaded: el.getAttribute("data-loaded-nodes"), rel: el.getAttribute("data-loaded-relationships") };
  });
  console.log("status", status);
  if (!status.has) break;
  await page.locator('[data-testid="graph-load-more"]').click();
  await page.waitForTimeout(700);
}
await page.getByRole("button", { name: "Fit graph to screen" }).click();
await page.waitForTimeout(1500);
console.log("full after fit", await page.evaluate(() => ({
  nodes: document.querySelectorAll(".react-flow__node").length,
  edges: document.querySelectorAll(".react-flow__edge").length,
  minimap: document.querySelectorAll(".react-flow__minimap-node").length,
  visibleNodeIds: [...document.querySelectorAll(".react-flow__node")].map((node) => node.getAttribute("data-id")),
  transform: getComputedStyle(document.querySelector(".react-flow__viewport")).transform,
})));
entry = await harness.graphCacheEntry(page, IDS.workspaceB, IDS.userB, "canvas");
merged = mergeCachedPages(entry.data.pages);
const visibleIds = new Set(await page.locator(".react-flow__node").evaluateAll((els) => els.map((el) => el.getAttribute("data-id"))));
const visibleRels = merged.snapshot.relationships.filter((rel) => rel.memberIds.every((id) => visibleIds.has(id)));
const visibleEdges = visibleRels.reduce((sum, rel) => sum + rel.memberIds.length - 1, 0);
console.log("expected visible edges", visibleEdges, "rels", visibleRels.length);
console.log("full projection", merged.projection, "pages", entry.data.pages.length);
await context.close();
await browser.close();
