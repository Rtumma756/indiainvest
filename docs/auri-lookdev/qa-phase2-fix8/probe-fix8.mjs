// AURI fix8 probe — does the idle scene read as 3D now? (Dec 9 2026)
// Waits for ready=1 on the Preview, then takes stage element shots
// 3 s apart (0/3/6/9/12 s) so the float (3.6 s), head yaw (7 s) and
// turntable (12 s) all show their range, plus a hero shot.
// Usage: node probe-fix8.mjs <url> <outPrefix> [variant]
//   variant: chromium-iphone (default, 390x844 DPR3) | chromium-desktop
// Env: QA_PROXY (relay, e.g. http://127.0.0.1:18084)
import { chromium } from "playwright-core";
import { writeFileSync } from "node:fs";

const url = process.argv[2];
const outPrefix = process.argv[3];
const variant = process.argv[4] || "chromium-iphone";
const proxy = process.env.QA_PROXY ? { server: process.env.QA_PROXY } : undefined;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const isIphone = variant.includes("iphone");
const browser = await chromium.launch({
  headless: true,
  proxy,
  args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
const context = await browser.newContext({
  viewport: isIphone ? { width: 390, height: 844 } : { width: 1280, height: 900 },
  deviceScaleFactor: isIphone ? 3 : 1,
  isMobile: isIphone,
  hasTouch: isIphone,
  userAgent: isIphone
    ? "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1"
    : undefined,
  reducedMotion: "no-preference",
  ignoreHTTPSErrors: true,
});
const page = await context.newPage();
const t0 = Date.now();
const pageErrors = [];
const consoleMsgs = [];
page.on("pageerror", (e) => pageErrors.push({ t: Date.now() - t0, text: String(e).slice(0, 500) }));
page.on("console", (m) => consoleMsgs.push({ t: Date.now() - t0, type: m.type(), text: m.text().slice(0, 300) }));

async function domState() {
  return page.evaluate(() => {
    const stage = document.querySelector("[data-auri-tier]");
    const canvas = stage ? stage.querySelector("canvas") : null;
    const diagEl = document.querySelector('[data-testid="auri-diag"]');
    return {
      diag: diagEl ? diagEl.textContent : null,
      tier: stage ? stage.getAttribute("data-auri-tier") : null,
      svgInStage: stage ? !!stage.querySelector("svg") : false,
      coverPresent: stage ? !!stage.querySelector('div[aria-hidden="true"]') : false,
      canvasCount: document.querySelectorAll("canvas").length,
      dpr: window.devicePixelRatio,
      scrollW: document.documentElement.scrollWidth,
      innerW: window.innerWidth,
    };
  });
}

console.log(`[${variant}] goto ${url}`);
await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });
let state = null;
for (let i = 0; i < 45; i++) {
  await sleep(2000);
  state = await domState();
  console.log(`[${variant}] ${Math.round((Date.now() - t0) / 1000)}s diag=${state.diag} tier=${state.tier} canvas=${state.canvasCount} svg=${state.svgInStage} cover=${state.coverPresent}`);
  if (/ready=1 glb=ready/.test(state.diag || "") || /tier=svg-/.test(state.tier || "")) break;
}
const settled = await domState();
console.log(`[${variant}] SETTLED ${JSON.stringify(settled)}`);

const stageLoc = page.locator("[data-auri-tier]").first();
// Element screenshots time out on scroll-into-view under SwiftShader
// (fix7 + this round): capture by clip instead — the stage is in the
// viewport at scrollY 0, so clip == element shot without the scroll.
async function shotStage(path) {
  const rect = await page.evaluate(() => {
    window.scrollTo(0, 0);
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
const shots = [];
for (let i = 0; i < 5; i++) {
  const p = `${outPrefix}-stage-s${i}.png`;
  await shotStage(p);
  shots.push(p);
  console.log(`[${variant}] shot s${i} at ${Math.round((Date.now() - t0) / 1000)}s`);
  if (i < 4) await sleep(3000);
}
await page.screenshot({ path: `${outPrefix}-hero.png` }).catch(() => {});

const summary = {
  variant,
  url,
  settled,
  shots,
  pageErrors,
  consoleErrorCount: consoleMsgs.filter((m) => m.type === "error").length,
  auriConsole: consoleMsgs.filter((m) => m.text.includes("[AURI]")).slice(0, 12),
};
writeFileSync(`${outPrefix}.json`, JSON.stringify(summary, null, 2));
console.log(`[${variant}] DONE diag=${settled.diag}`);
await browser.close();
process.exit(0);
