import { chromium } from "@playwright/test";

const baseUrl = "http://localhost:3100";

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
  
  // Get the dialog and dump its HTML
  const dialog = page.locator('[role="dialog"]');
  const dialogHtml = await dialog.innerHTML();
  console.log("Dialog HTML (first 5000):", dialogHtml.substring(0, 5000));
  
  await browser.close();
}

test().catch(console.error);