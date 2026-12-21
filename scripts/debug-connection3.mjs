import { chromium } from "@playwright/test";

const baseUrl = "http://localhost:3100";

const IDS = {
  workspaceA: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  userA: "11111111-1111-4111-8111-111111111111",
  light: "10000000-0000-4000-8000-000000000001",
  music: "10000000-0000-4000-8000-000000000002",
  lightMusic: "20000000-0000-4000-8000-000000000001",
};

async function readConnection(page, id) {
  return page.evaluate(async (connId) => {
    const names = (await indexedDB.databases())
      .map((item) => item.name)
      .filter((name) => name && name.startsWith("symposium-demo"));
    if (!names[0]) return null;
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open(names[0]);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const record = await new Promise((resolve, reject) => {
      const req = db.transaction("connections", "readonly").objectStore("connections").get(connId);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return record;
  }, id);
}

async function readConnectionMembers(page, connectionId) {
  return page.evaluate(async (cId) => {
    const names = (await indexedDB.databases())
      .map((item) => item.name)
      .filter((name) => name && name.startsWith("symposium-demo"));
    if (!names[0]) return null;
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open(names[0]);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const rows = await new Promise((resolve, reject) => {
      const req = db.transaction("connectionMembers", "readonly").objectStore("connectionMembers").index("by-connection").getAll(["aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", cId]);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return rows;
  }, connectionId);
}

async function test() {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const page = await browser.newPage();
  await page.goto(`${baseUrl}/playground`, { waitUntil: "networkidle" });
  await page.locator('[aria-label="Graph counts"]').waitFor({ timeout: 15_000 });

  // Try to create a new connection through the UI
  console.log("--- Creating new connection through UI ---");
  
  // Click Create button
  await page.locator('button:has-text("Create")').click();
  await page.waitForTimeout(1000);
  
  // Check what dialog opens
  const dialogText = await page.locator('[role="dialog"]').innerText().catch(() => "No dialog");
  console.log("Dialog text:", dialogText);
  
  // Check for connection creation options
  const allText = await page.locator('body').innerText();
  console.log("All text (first 2000):", allText.substring(0, 2000));
  
  await browser.close();
}

test().catch(console.error);