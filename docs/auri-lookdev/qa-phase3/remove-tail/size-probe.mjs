// Builder sizing probe — AURI hero sizing fix (Dec 9, 2026).
// Measures the Genie-first home hero + mascot at 390px and desktop
// on the local build. Adapted from the phase-3 QA hero-size probe.
import { execFile } from "node:child_process";
import http from "node:http";
import fs from "node:fs";
import WebSocket from "ws";

const CHROME = "/home/hatch/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome";
const PORT = Number(process.env.QA_CDP_PORT || 9237);
const BASE = process.env.PROBE_BASE || "http://localhost:3105";
const OUT = "docs/auri-lookdev/qa-phase3/remove-tail";
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function getJson(url) {
  return new Promise((res, rej) => {
    http.get(url, (r) => { let b = ""; r.on("data", (c) => (b += c)); r.on("end", () => { try { res(JSON.parse(b)); } catch (e) { rej(e); } }); }).on("error", rej);
  });
}
function launchChrome(size) {
  const args = ["--headless=new", `--remote-debugging-port=${PORT}`, "--no-sandbox", "--enable-unsafe-swiftshader", "--use-angle=swiftshader", "--autoplay-policy=no-user-gesture-required", `--window-size=${size}`, "--hide-scrollbars", "about:blank"];
  return execFile(CHROME, args, () => {});
}
async function connectPage() {
  let targets;
  for (let i = 0; i < 40; i++) { try { targets = await getJson(`http://localhost:${PORT}/json/list`); break; } catch { await sleep(500); } }
  const page = targets.find((t) => t.type === "page");
  const ws = new WebSocket(page.webSocketDebuggerUrl, { perMessageDeflate: false });
  await new Promise((res) => ws.on("open", res));
  return ws;
}
function makeClient(ws) {
  let id = 0; const pending = new Map(); const errors = [];
  ws.on("message", (d) => {
    const m = JSON.parse(d);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    if (m.method === "Runtime.exceptionThrown") errors.push(JSON.stringify(m.params.exceptionDetails).slice(0, 300));
    if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") errors.push(m.params.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 300));
  });
  const send = (method, params = {}) => new Promise((res) => { const mid = ++id; pending.set(mid, res); ws.send(JSON.stringify({ id: mid, method, params })); });
  const ev = async (expr) => {
    const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.result?.exceptionDetails) return { __error: JSON.stringify(r.result.exceptionDetails).slice(0, 400) };
    return r.result?.result?.value;
  };
  const shot = async (name) => { const r = await send("Page.captureScreenshot", { format: "png" }); if (r.result?.data) fs.writeFileSync(`${OUT}/${name}`, Buffer.from(r.result.data, "base64")); };
  const pump = async (n) => { for (let i = 0; i < n; i++) await send("Page.captureScreenshot", { format: "jpeg", quality: 30, clip: { x: 0, y: 0, width: 16, height: 16, scale: 0.1 } }); };
  return { send, ev, shot, pump, errors };
}

const MEASURE = `(() => {
  const hero = document.querySelector('[data-testid="genie-home"]');
  const el = document.querySelector('[data-testid="genie-hero-mascot"]');
  const r = (n) => n ? [Math.round(n.getBoundingClientRect().width), Math.round(n.getBoundingClientRect().height), Math.round(n.getBoundingClientRect().left), Math.round(n.getBoundingClientRect().top)] : null;
  const cv = el?.querySelector('canvas');
  const cs = hero ? getComputedStyle(hero) : null;
  const fab = document.querySelector('.genie-fab');
  return {
    vw: window.innerWidth, vh: window.innerHeight,
    docScrollW: document.documentElement.scrollWidth,
    heroRect: r(hero),
    heroJustify: cs?.justifyContent,
    mascotRect: r(el),
    canvasCss: cv ? [Math.round(cv.getBoundingClientRect().width), Math.round(cv.getBoundingClientRect().height)] : null,
    micRect: r(document.querySelector('[data-testid="genie-home-mic"]')),
    textRect: r(document.querySelector('[data-testid="genie-home-text"]')),
    chipsRect: r(document.querySelector('.genie-home-chips')),
    noteRect: r(document.querySelector('.genie-home-note')),
    disclRect: r(document.querySelector('.genie-home-disclaimer')),
    fabRect: r(fab),
    panelRect: r(document.querySelector('.genie-panel')),
    panelOpen: !!document.querySelector('.genie-panel'),
  };
})()`;

async function runViewport(label, w, h, mobile) {
  const chrome = launchChrome(`${w},${h}`);
  const ws = await connectPage();
  const c = await makeClient(ws);
  await c.send("Runtime.enable"); await c.send("Page.enable");
  await c.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile });
  await c.send("Page.navigate", { url: `${BASE}/app` });
  for (let i = 0; i < 60; i++) { if (await c.ev(`!!document.querySelector('[data-testid="genie-hero-mascot"]')`)) break; await sleep(1000); }
  await sleep(1500);
  // wait for the 3D canvas (chunk + GLB load)
  for (let i = 0; i < 60; i++) { if (await c.ev(`!!document.querySelector('[data-testid="genie-hero-mascot"] canvas')`)) break; await sleep(1000); }
  await c.pump(3);
  await sleep(1200);
  console.log(`--- ${label} browsing (scroll 0, panel closed) ---`);
  console.log(JSON.stringify(await c.ev(MEASURE)));
  await c.shot(`${label}-browsing.png`);
  // scroll down past the hero -> mascot should minimize to the 76px floating assistant
  await c.ev(`window.scrollTo({ top: document.body.scrollHeight, behavior: "instant" })`);
  await sleep(1500);
  await c.pump(2);
  console.log(`--- ${label} scrolled to bottom ---`);
  console.log(JSON.stringify(await c.ev(MEASURE)));
  await c.shot(`${label}-scrolled.png`);
  // scroll back to top -> mascot expands in the hero again
  await c.ev(`window.scrollTo({ top: 0, behavior: "instant" })`);
  await sleep(1500);
  await c.pump(2);
  console.log(`--- ${label} back to top ---`);
  console.log(JSON.stringify(await c.ev(MEASURE)));
  // open the Genie panel via the mic button (the expanded mascot
  // itself is not a button) -> mascot stays expanded in the hero,
  // hero switches to top-aligned so the figure sits above the panel
  await c.ev(`document.querySelector('[data-testid="genie-home-mic"]')?.click()`);
  await sleep(1500);
  await c.pump(3);
  console.log(`--- ${label} panel-open ---`);
  console.log(JSON.stringify(await c.ev(MEASURE)));
  await c.shot(`${label}-panel-open.png`);
  // close the panel -> back to mini
  await c.ev(`[...document.querySelectorAll('.genie-panel button')].find(b => b.textContent.trim() === '✕' || b.getAttribute('aria-label')?.includes('lose'))?.click()`);
  await sleep(1500);
  console.log(`--- ${label} after-close ---`);
  console.log(JSON.stringify(await c.ev(MEASURE)));
  console.log(`--- ${label} console errors: ${JSON.stringify(c.errors)} ---`);
  ws.close(); chrome.kill();
  await sleep(1000);
}

await runViewport("390", 390, 844, true);
await runViewport("1440", 1440, 900, false);
process.exit(0);
