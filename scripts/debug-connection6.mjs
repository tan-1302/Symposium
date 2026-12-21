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
  await page.waitForTimeout(500);
  
  // Click Connection option
  await page.locator('button:has-text("Connection")').click();
  await page.waitForTimeout(500);
  
  // Get the dialog and find member checkboxes
  const dialog = page.locator('[role="dialog"]');
  
  // Check for checkboxes or selectable items
  const checkboxes = await dialog.locator('input[type="checkbox"]').all();
  console.log("Checkboxes found:", checkboxes.length);
  
  // Try to find member items with data attributes
  const memberItems = await dialog.locator('[data-testid^="member-"], [data-observation-id]').all();
  console.log("Member items found:", memberItems.length);
  
  // Try clicking the first two member items using force click
  if (checkboxes.length >= 2) {
    await checkboxes[0].click({ force: true });
    await page.waitForTimeout(200);
    await checkboxes[1].click({ force: true });
    await page.waitForTimeout(200);
  } else {
    // Try clicking on the member rows
    const memberRows = await dialog.locator('label:has-text("Light"), label:has-text("Music")').all();
    console.log("Member rows found:", memberRows.length);
    if (memberRows.length >= 2) {
      await memberRows[0].click({ force: true });
      await page.waitForTimeout(200);
      await memberRows[1].click({ force: true });
      await page.waitForTimeout(200);
    }
  }
  
  // Fill in title
  await page.locator('#create-connection-title').fill('Test Connection Light-Music');
  await page.locator('#create-connection-summary').fill('Test summary');
  
  // Click Create Connection
  await page.locator('button:has-text("Create Connection")').click();
  await page.waitForTimeout(3000);
  
  // Check if connection was created - look for it in the graph
  await page.waitForTimeout(2000);
  
  // Check IndexedDB for new connections
  const allConnections = await page.evaluate(async () => {
    const names = (await indexedDB.databases())
      .map((item) => item.name)
      .filter((name) => name && name.startsWith("symposium-demo"));
    if (!names[0]) return null;
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open(names[0]);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const records = await new Promise((resolve, reject) => {
      const req = db.transaction("connections", "readonly").objectStore("connections").getAll();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return records;
  });
  
  console.log("All connections:", JSON.stringify(allConnections.map(c => ({ id: c.id, title: c.title, memberIds: c.memberIds, workspaceId: c.workspaceId, status: c.status }))));
  
  // Find the new connection
  const newConn = allConnections.find(c => c.title === 'Test Connection Light-Music');
  if (newConn) {
    console.log("New connection found:", newConn.id);
    
    // Check connection members
    const members = await readConnectionMembers(page, newConn.id);
    console.log("New connection members:", JSON.stringify(members.map(m => ({ key: m.key, observationId: m.observationId, ordinal: m.ordinal }))));
    
    // Try to navigate to it
    await page.goto(`${baseUrl}/connections/${newConn.id}`, { waitUntil: "networkidle" });
    await page.waitForTimeout(2000);
    const pageText = await page.locator('main').innerText();
    console.log("Page text (first 500):", pageText.substring(0, 500));
  } else {
    console.log("New connection NOT found in IndexedDB");
  }
  
  await browser.close();
}

test().catch(console.error);