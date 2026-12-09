// Phase-2 third-diagnosis probe (Dec 9 2026) — evidence only, no code changes.
// Headless Chromium via CDP. Samples the AURI signals every 5 s.
// Variants:
//   default            — sanity replicate (expect canvas ~15 s)
//   mm-reduce          — prefers-reduced-motion emulated reduce (replicate round 2c)
//   ls-off             — localStorage 'off' only (control: expect canvas)
//   ls-off-mm-reduce   — localStorage 'off' + emulated reduce (THE divergence
//                        scenario: toggle should read NOT pressed, attribute
//                        'false', yet AuriCharacter reads raw matchMedia)
//   webgl-off          — chrome --disable-webgl --disable-webgl2 (renderer
//                        creation failure; tests round-2 claim that a render
//                        failure leaves the canvas in the DOM)
//   webgl-off-ls-off   — webgl off + localStorage 'off'
// Usage: node probe-fix3.mjs <url> <outPrefix> [variant] [waitMs] [width] [height]
// Env: QA_PROXY (relay), QA_CDP_PORT (default 9360).
import { execFile } from "node:child_process";
import { writeFileSync } from "node:fs";

const CHROME = `${process.env.HOME}/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome`;
const PORT = parseInt(process.env.QA_CDP_PORT || "9360", 10);
const url = process.argv[2];
const outPrefix = process.argv[3];
const variant = process.argv[4] || "default";
const waitMs = parseInt(process.argv[5] || "75000", 10);
const width = parseInt(process.argv[6] || "1280", 10);
const height = parseInt(process.argv[7] || "900", 10);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const proxyArgs = process.env.QA_PROXY
  ? [`--proxy-server=${process.env.QA_PROXY}`, "--proxy-bypass-list=localhost,127.0.0.1", "--ignore-certificate-errors"]
  : [];

const webglOff = variant.startsWith("webgl-off");
const chromeArgs = webglOff
  ? ["--headless=new", "--no-sandbox", `--remote-debugging-port=${PORT}`, "--no-first-run", "--no-default-browser-check",
     "--disable-webgl", "--disable-webgl2", "--disable-gpu", ...proxyArgs, `--window-size=${width},${height}`, "about:blank"]
  : ["--headless=new", "--no-sandbox", `--remote-debugging-port=${PORT}`, "--no-first-run", "--no-default-browser-check",
     "--use-angle=swiftshader", "--enable-unsafe-swiftshader", ...proxyArgs, `--window-size=${width},${height}`, "about:blank"];

const child = execFile(CHROME, chromeArgs, () => undefined);
for (let i = 0; i < 50; i++) { try { const r = await fetch(`http://127.0.0.1:${PORT}/json/version`); if (r.ok) break; } catch {} await sleep(200); }
const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
const page = targets.find((t) => t.type === "page");
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map();
const consoleMsgs = []; const exceptions = []; const failedReqs = []; const auriLogs = [];
const netReqs = [];
const t0 = Date.now();
ws.onmessage = (m) => {
  const msg = JSON.parse(m.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  if (msg.method === "Runtime.exceptionThrown") exceptions.push({ t: Date.now() - t0, text: String(msg.params?.exceptionDetails?.exception?.description || msg.params?.exceptionDetails?.text || "exception").slice(0, 800) });
  if (msg.method === "Runtime.consoleAPICalled") {
    const text = msg.params.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 800);
    consoleMsgs.push({ t: Date.now() - t0, type: msg.params.type, text });
    if (text.includes("[AURI]")) auriLogs.push({ t: Date.now() - t0, type: msg.params.type, text });
  }
  if (msg.method === "Network.loadingFailed") failedReqs.push({ t: Date.now() - t0, error: msg.params.errorText, cancelled: msg.params.canceled, url: msg.params?.type });
  if (msg.method === "Network.responseReceived") {
    const u = msg.params.response.url;
    if (/\/auri\/|\/draco\//i.test(u)) netReqs.push({ t: Date.now() - t0, status: msg.params.response.status, url: u });
    if (msg.params.response.status >= 400) failedReqs.push({ t: Date.now() - t0, status: msg.params.response.status, url: u });
  }
};
const send = (method, params = {}) => new Promise((resolve) => { const mid = ++id; pending.set(mid, resolve); ws.send(JSON.stringify({ id: mid, method, params })); });
const evalJs = async (e) => { const r = await send("Runtime.evaluate", { expression: e, awaitPromise: true, returnByValue: true }); return r.result?.result?.value; };
await send("Page.enable"); await send("Runtime.enable"); await send("Network.enable");
if (variant === "ls-off" || variant === "ls-off-mm-reduce" || variant === "webgl-off-ls-off") {
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `try{localStorage.setItem('indiainvest-reduce-motion','off');}catch(e){}` });
}
if (variant === "mm-reduce" || variant === "ls-off-mm-reduce") {
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
}
await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width <= 480 });
await send("Page.navigate", { url });
const navT = Date.now();

const SAMPLE = `(()=>{const c=document.querySelector('canvas');const w=document.querySelector('[data-auri-tier]');const html=document.documentElement;const gl=(()=>{try{const t=document.createElement('canvas');const g2=t.getContext('webgl2');if(g2){const ext=g2.getExtension('WEBGL_debug_renderer_info');return 'webgl2:'+(ext?g2.getParameter(ext.UNMASKED_RENDERER_WEBGL):'ok');}const g1=t.getContext('webgl');return g1?'webgl1':'none';}catch(e){return 'ERR:'+e.message;}})();const bobEl=document.querySelector('.auri-svg-bob');const bob=bobEl?{top:+bobEl.getBoundingClientRect().top.toFixed(2),anim:getComputedStyle(bobEl).animationName}:null;const tog=[...document.querySelectorAll('button')].find(x=>/reduce motion/i.test(x.textContent||''));return {canvas: c?{w:c.width,h:c.height}:null, canvasCount: document.querySelectorAll('canvas').length, tier: w?w.getAttribute('data-auri-tier'):null, reduceMotion: html.getAttribute('data-reduce-motion'), cores: navigator.hardwareConcurrency, mem: navigator.deviceMemory, mmReduce: matchMedia('(prefers-reduced-motion: reduce)').matches, lsMotion: (()=>{try{return localStorage.getItem('indiainvest-reduce-motion');}catch(e){return 'ERR';}})(), webgl: gl, svgInStage: w?w.querySelectorAll('svg').length:null, animClasses: {bob: !!document.querySelector('.auri-svg-bob'), blink: !!document.querySelector('.auri-svg-blink'), glow: !!document.querySelector('.auri-svg-glow')}, bob, toggle: tog?{pressed: tog.getAttribute('aria-pressed'), text: (tog.textContent||'').trim().slice(0,40)}:null, title: document.title};})()`;

const samples = [];
let canvasFirstSeenMs = null; let tierFirstSeenMs = null; let tierFirst = null;
const shotAt = [5, 30, 60];
const shotDone = new Set();
const shoot = async (label) => {
  const shot = await send("Page.captureScreenshot", { format: "png" });
  if (shot.result?.data) writeFileSync(`${outPrefix}-${label}.png`, Buffer.from(shot.result.data, "base64"));
};
const nSamples = Math.floor(waitMs / 5000);
for (let i = 1; i <= nSamples; i++) {
  await sleep(5000);
  const s = await evalJs(SAMPLE).catch(() => null);
  const now = Date.now() - navT;
  if (s) {
    samples.push({ t: Math.round(now / 1000), ...s });
    if (s.canvas && canvasFirstSeenMs === null) canvasFirstSeenMs = now;
    if (s.tier && tierFirstSeenMs === null) { tierFirstSeenMs = now; tierFirst = s.tier; }
  } else {
    samples.push({ t: Math.round(now / 1000), error: "evaluate failed" });
  }
  const sec = Math.round(now / 1000);
  for (const target of shotAt) {
    if (sec >= target && !shotDone.has(target)) { shotDone.add(target); await shoot(`${target}s`); }
  }
}
// Animation probe: sample the bob element top twice, 1.5 s apart.
const bobProbe = await evalJs(`(()=>{const el=document.querySelector('.auri-svg-bob');if(!el) return {bob:null};return {top1:+el.getBoundingClientRect().top.toFixed(2)};})()`).catch(() => null);
await sleep(1500);
const bobProbe2 = await evalJs(`(()=>{const el=document.querySelector('.auri-svg-bob');if(!el) return {bob:null};return {top2:+el.getBoundingClientRect().top.toFixed(2)};})()`).catch(() => null);
const result = {
  url, variant, width, height, waitMs, navMs: Date.now() - navT,
  canvasFirstSeenMs, tierFirstSeenMs, tierFirst,
  samples, auriLogs, exceptions,
  consoleErrors: consoleMsgs.filter((m) => m.type === "error").slice(0, 30),
  consoleWarns: consoleMsgs.filter((m) => m.type === "warning").slice(0, 10),
  failedReqs, netReqs,
  bobProbe: { ...bobProbe, ...bobProbe2 },
  allConsole: consoleMsgs.slice(0, 80),
};
writeFileSync(`${outPrefix}.json`, JSON.stringify(result, null, 2));
console.log(JSON.stringify({ variant, canvasFirstSeenMs, tierFirstSeenMs, tierFirst, auriLogs, exceptions: exceptions.length, failedReqs, netReqs, bobProbe: result.bobProbe, lastSample: samples[samples.length - 1] }, null, 2));
child.kill("SIGKILL");
