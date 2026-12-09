// Measure the lazy AURI bundle transfer size on the live Preview:
// sum transferSize of all .js responses loaded by /app (initial + lazy).
import { chromium } from "playwright-core";
const url = process.argv[2];
const proxy = process.env.QA_PROXY;
const browser = await chromium.launch({ args: proxy ? [`--proxy-server=${proxy}`] : [] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });
await page.waitForFunction(() => document.body?.textContent?.includes("AURI tier=canvas"), null, { timeout: 180000 }).catch(() => {});
await page.waitForTimeout(5000);
const entries = await page.evaluate(() => performance.getEntriesByType("resource").filter(e => e.name.endsWith(".js")).map(e => ({ name: e.name.split("/").pop(), transfer: e.transferSize, encoded: e.encodedBodySize })));
let total = 0;
for (const e of entries) { console.log(e.name, "transfer", e.transfer); total += e.transfer; }
console.log("TOTAL_JS_TRANSFER", total);
await browser.close();
