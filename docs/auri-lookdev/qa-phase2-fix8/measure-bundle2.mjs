// Split JS transfer into initial (loaded before the AURI lazy import
// resolves) vs lazy (loaded after). Marks t0 at nav start; the lazy
// import fires once the page JS runs, so chunks starting after the
// first paint / after the diag line appears are the lazy set.
import { chromium } from "playwright-core";
const url = process.argv[2];
const proxy = process.env.QA_PROXY;
const browser = await chromium.launch({ args: proxy ? [`--proxy-server=${proxy}`] : [] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const t0 = Date.now();
await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });
await page.waitForFunction(() => document.body?.textContent?.includes("AURI tier=canvas"), null, { timeout: 180000 }).catch(() => {});
await page.waitForTimeout(8000);
const entries = await page.evaluate(() => performance.getEntriesByType("resource").filter(e => e.name.endsWith(".js")).map(e => ({ name: e.name.split("/").pop(), start: Math.round(e.startTime), transfer: e.transferSize })));
// The lazy import is requested once the page hydrates (~first paint).
// Heuristic: chunks starting >1500ms after nav start are the lazy set
// (the initial framework chunks all start within the first second).
let initial = 0, lazy = 0;
for (const e of entries) {
  const bucket = e.start > 1500 ? "LAZY " : "init ";
  console.log(bucket, String(e.start).padStart(6), e.name, e.transfer);
  if (e.start > 1500) lazy += e.transfer; else initial += e.transfer;
}
console.log("INITIAL_JS", initial, "LAZY_JS", lazy, "TOTAL", initial + lazy);
await browser.close();
