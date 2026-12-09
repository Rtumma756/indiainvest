// AURI fix8 think probe — do the orbital particles render at all?
// Loads the Preview, waits for ready=1 (idle), screenshots the stage,
// then submits a typed question (thinking state, particles 0.7) and
// screenshots the stage again. If particles appear at 0.7 but not at
// 0.4, the system works and idle is a framing/opacity issue; if they
// appear at neither, the particle system itself is broken.
// Usage: node probe-fix8-think.mjs <url> <outPrefix>
// Env: QA_PROXY (relay, e.g. http://127.0.0.1:18084)
import { chromium } from "playwright-core";
import { writeFileSync } from "node:fs";

const url = process.argv[2];
const outPrefix = process.argv[3];
const proxy = process.env.QA_PROXY ? { server: process.env.QA_PROXY } : undefined;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch({
  headless: true,
  proxy,
  args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 3,
  isMobile: true,
  hasTouch: true,
  userAgent:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1",
  reducedMotion: "no-preference",
  ignoreHTTPSErrors: true,
});
const page = await context.newPage();
const t0 = Date.now();
const pageErrors = [];
page.on("pageerror", (e) => pageErrors.push({ t: Date.now() - t0, text: String(e).slice(0, 500) }));

async function diag() {
  return page.evaluate(() => {
    const el = document.querySelector('[data-testid="auri-diag"]');
    return el ? el.textContent : null;
  });
}

console.log(`goto ${url}`);
await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });
let d = null;
for (let i = 0; i < 45; i++) {
  await sleep(2000);
  d = await diag();
  if (/ready=1 glb=ready/.test(d || "")) break;
}
console.log(`settled ${Math.round((Date.now() - t0) / 1000)}s diag=${d}`);
const stageLoc = page.locator("[data-auri-tier]").first();
// Element screenshots time out on scroll-into-view under SwiftShader:
// capture by clip instead (stage is in the viewport at scrollY 0).
async function shotStage(path) {
  const rect = await page.evaluate(async () => {
    // Instant scroll: the page uses smooth scroll-behavior, so a plain
    // scrollTo(0,0) is still animating when the rect is measured and
    // the clip lands on the wrong region (seen in the think probe).
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    await new Promise((r) => setTimeout(r, 500));
    const el = document.querySelector("[data-auri-tier]");
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  });
  if (!rect) {
    console.log(`shot ${path} failed: no stage`);
    return;
  }
  await page.screenshot({ path, clip: rect }).catch((e) => console.log(`shot ${path} failed`, String(e).slice(0, 200)));
}
await shotStage(`${outPrefix}-stage-idle.png`);

const input = page.locator('input[placeholder*="question" i]').first();
const think = { inputFound: (await input.count()) > 0 };
if (think.inputFound) {
  await input.fill("What is NIFTY doing today?");
  const sendBtn = page.locator('button:has-text("Send")').first();
  think.sendFound = (await sendBtn.count()) > 0;
  if (think.sendFound) {
    await sendBtn.click();
    await sleep(4000);
    think.diagThinking = await diag();
    await shotStage(`${outPrefix}-stage-thinking.png`);
    think.shot = true;
    await sleep(4000);
    think.diagThinking2 = await diag();
    await shotStage(`${outPrefix}-stage-thinking2.png`);
  }
}
console.log(`think: ${JSON.stringify(think)}`);
writeFileSync(`${outPrefix}.json`, JSON.stringify({ url, think, pageErrors }, null, 2));
await browser.close();
process.exit(0);
