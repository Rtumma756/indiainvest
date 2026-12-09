// Phase 2 probe driver (builder's own verification, not independent QA).
// Drives the /auri-v3-preview diagnostic page in headless Chromium
// (SwiftShader) via CDP and the /app hero at 390px. BASE defaults to
// the local prod build; set PROBE_BASE to run against a Preview URL.
//   - all 11 clip states + sleeping via driveState (stills + debugInfo)
//   - crossfade weight trajectory (HeadlessExperimental.beginFrame
//     stepping, sampled between frames)
//   - full simulated Talk arc via the real bus (listening → thinking
//     → researching → explaining → listening → positive → error →
//     goodbye dissolve → sleeping → wake)
//   - oscillator speech probe (RMS → mouth, no fallback warning)
//   - word-boundary probe (per-word envelope + visemes)
//   - hero: no auri-diag in DOM, mini floating mascot while browsing,
//     expanded hero mascot once the Genie panel opens
// SwiftShader pumps rAF slowly on its own (~1–2 fps); a screenshot
// forces ~6 frames (~0.3 s mixer time at the 0.05 s dt clamp), so
// screenshots are the coarse pump and beginFrame the fine stepper.
// Wall-clock timers (researching 300 ms hold, word boundaries) fire
// in real time; the controller reads them on the next pumped frame.
import { execFile } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import WebSocket from "ws";

const OUT = process.argv[2] || "docs/auri-lookdev/qa-phase3/phase2-probe";
const CHROME = "/home/hatch/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome";
const PORT = 9233;
const BASE = process.env.PROBE_BASE || "http://localhost:3101";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

fs.mkdirSync(OUT, { recursive: true });
const report = { states: {}, events: {}, speech: {}, hero: {}, consoleErrors: [], failedResponses: [], jsTransfers: [] };

function getJson(url) {
  return new Promise((res, rej) => {
    http.get(url, (r) => {
      let b = "";
      r.on("data", (c) => (b += c));
      r.on("end", () => { try { res(JSON.parse(b)); } catch (e) { rej(e); } });
    }).on("error", rej);
  });
}

function launchChrome(windowSize) {
  // PROBE_PROXY: headless Chrome does not read the shell's proxy env
  // vars, so an external PROBE_BASE (e.g. a Vercel Preview) fails with
  // ERR_TUNNEL_CONNECTION_FAILED unless the egress proxy is passed
  // explicitly. Set PROBE_PROXY to the full proxy URL (with auth) from
  // the environment at run time; never write it into a file. Local
  // runs (localhost) leave it unset.
  const args = [
    "--headless=new", `--remote-debugging-port=${PORT}`, "--no-sandbox",
    "--enable-unsafe-swiftshader", "--use-angle=swiftshader",
    "--autoplay-policy=no-user-gesture-required",
    `--window-size=${windowSize}`, "--hide-scrollbars", "about:blank",
  ];
  if (process.env.PROBE_PROXY) {
    args.splice(2, 0, `--proxy-server=${process.env.PROBE_PROXY}`);
    // The egress proxy MITMs TLS with its own CA, which curl trusts via
    // the system bundle but this Chromium build does not — probe-only.
    args.splice(2, 0, "--ignore-certificate-errors");
  }
  return execFile(CHROME, args, () => {});
}

async function connectPage() {
  let targets;
  for (let i = 0; i < 40; i++) {
    try { targets = await getJson(`http://localhost:${PORT}/json/list`); break; }
    catch { await sleep(500); }
  }
  const page = targets.find((t) => t.type === "page");
  const ws = new WebSocket(page.webSocketDebuggerUrl, { perMessageDeflate: false });
  await new Promise((res) => ws.on("open", res));
  return ws;
}

function makeClient(ws) {
  let id = 0;
  const pending = new Map();
  const consoleErrors = [];
  const failedResponses = [];
  ws.on("message", (d) => {
    const m = JSON.parse(d);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    if (m.method === "Runtime.exceptionThrown")
      consoleErrors.push(JSON.stringify(m.params.exceptionDetails).slice(0, 300));
    if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error")
      consoleErrors.push(m.params.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 300));
    if (m.method === "Runtime.consoleAPICalled" && m.params.type === "warning")
      consoleErrors.push(`WARN: ${m.params.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 200)}`);
    if (m.method === "Network.responseReceived" && m.params.response.status >= 400)
      failedResponses.push(`${m.params.response.status} ${m.params.response.url}`);
  });
  const send = (method, params = {}) => new Promise((res) => {
    const mid = ++id;
    pending.set(mid, res);
    ws.send(JSON.stringify({ id: mid, method, params }));
  });
  const evalJs = async (expr) => {
    const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.result?.exceptionDetails) return { error: JSON.stringify(r.result.exceptionDetails).slice(0, 400) };
    return r.result?.result?.value;
  };
  const shot = async (name) => {
    const r = await send("Page.captureScreenshot", { format: "png" });
    if (r.result?.data) fs.writeFileSync(path.join(OUT, name), Buffer.from(r.result.data, "base64"));
  };
  // Coarse pump: a screenshot forces ~6 rAF frames (~0.3 s mixer).
  // Data is discarded — only named stills are kept.
  const pump = async (n) => {
    for (let i = 0; i < n; i++) await send("Page.captureScreenshot", { format: "png" });
  };
  // Fine stepper: beginFrame advances ~0–1 frames per call; sample
  // the mixer after each step to catch a mid-crossfade weight pair.
  const stepFrames = async (n, sample) => {
    const samples = [];
    for (let i = 0; i < n; i++) {
      await send("HeadlessExperimental.beginFrame", { interval: 0.016 });
      await sleep(60);
      if (sample) samples.push(await sample());
    }
    return samples;
  };
  return { send, evalJs, shot, pump, stepFrames, consoleErrors, failedResponses };
}

// ------------------------------------------------------------------ diag
const chrome = launchChrome("800,1000");
const ws = await connectPage();
const c = await makeClient(ws);
await c.send("Runtime.enable");
await c.send("Page.enable");
await c.send("Network.enable");
await c.send("HeadlessExperimental.enable");
await c.send("Page.navigate", { url: `${BASE}/auri-v3-preview` });

// Wait for the probe hook + controller.
let ready = false;
for (let i = 0; i < 120; i++) {
  const v = await c.evalJs(`!!(window.__AURI_V3_PROBE__ && window.__AURI_V3_PROBE__.debugInfo)`);
  if (v === true) { ready = true; break; }
  await sleep(1000);
}
if (!ready) {
  console.log("FATAL: diagnostic page probe hook never became ready");
  process.exit(1);
}
await c.pump(4);
// Live JS transfer sizes (performance entries, after the lazy chunk loads).
const transfers = await c.evalJs(`performance.getEntriesByType('resource').filter(e => e.name.includes('.js')).map(e => ({ url: e.name.split('/').pop(), transfer: e.transferSize, decoded: e.decodedBodySize }))`);
report.jsTransfers = transfers;
const info0 = await c.evalJs(`window.__AURI_V3_PROBE__.debugInfo`);
console.log("controller ready:", JSON.stringify({ state: info0.state, oneShot: info0.oneShot, clips: info0.clips.length, morphs: Object.keys(info0.morphs).length }));
report.events.greetingOnMount = { state: info0.state, oneShot: info0.oneShot };

// --- all 11 clip states + sleeping via driveState ---
const LOOP_STATES = ["idle", "listening", "thinking", "researching", "speaking", "explaining"];
const ONE_SHOTS = ["greeting", "positive", "negative", "error", "goodbye"];
for (const s of [...LOOP_STATES, "sleeping"]) {
  await c.evalJs(`window.__AURI_V3_PROBE__.driveState(${JSON.stringify(s)})`);
  await c.pump(5);
  const info = await c.evalJs(`window.__AURI_V3_PROBE__.debugInfo`);
  await c.shot(`10-${s}.png`);
  report.states[s] = {
    state: info.state, oneShot: info.oneShot,
    runningActions: info.mixerActions.filter((a) => a.running).map((a) => `${a.clip}@${a.weight}`),
    frame: await c.evalJs(`window.__AURI_V3_PROBE__.frame`),
  };
  console.log(`state ${s}:`, JSON.stringify(report.states[s]));
}
for (const s of ONE_SHOTS) {
  await c.evalJs(`window.__AURI_V3_PROBE__.driveState(${JSON.stringify(s)})`);
  await c.pump(2);
  const mid = await c.evalJs(`window.__AURI_V3_PROBE__.debugInfo`);
  await c.shot(`11-${s}-mid.png`);
  // One-shots run 1.5–2.5 s + 0.3 s crossfade back ≈ 10 pumps.
  await c.pump(10);
  const end = await c.evalJs(`window.__AURI_V3_PROBE__.debugInfo`);
  await c.shot(`11-${s}-end.png`);
  report.states[s] = {
    midOneShot: mid.oneShot, midDissolve: +mid.dissolve.toFixed(2),
    midRunning: mid.mixerActions.filter((a) => a.running).map((a) => `${a.clip}@${a.weight}`),
    endState: end.state, endOneShot: end.oneShot, endDissolve: +end.dissolve.toFixed(2),
    endRunning: end.mixerActions.filter((a) => a.running).map((a) => `${a.clip}@${a.weight}`),
  };
  console.log(`one-shot ${s}:`, JSON.stringify(report.states[s]));
}

// --- crossfade weight trajectory (fine stepper) ---
await c.evalJs(`window.__AURI_V3_PROBE__.driveState("listening")`);
await c.pump(5);
await c.evalJs(`window.__AURI_V3_PROBE__.driveState("thinking")`);
const trajectory = await c.stepFrames(14, async () => {
  const info = await c.evalJs(`window.__AURI_V3_PROBE__.debugInfo`);
  return info.mixerActions.filter((a) => a.running).map((a) => `${a.clip}@${a.weight}`).join(" + ");
});
report.events.crossfadeTrajectory = trajectory;
console.log("crossfade trajectory:", JSON.stringify(trajectory));
await c.pump(5);

// --- full simulated Talk arc via the real bus ---
const emit = (e) => c.evalJs(`window.__AURI_V3_PROBE__.emit(${JSON.stringify(e)})`);
const arc = [];
const arcStep = async (label, fn, pumps = 4) => {
  await fn();
  await c.pump(pumps);
  const info = await c.evalJs(`window.__AURI_V3_PROBE__.debugInfo`);
  arc.push({ label, state: info.state, oneShot: info.oneShot, dissolve: +info.dissolve.toFixed(2) });
  console.log(`arc ${label}:`, JSON.stringify(arc[arc.length - 1]));
};
await arcStep("session-opened", () => emit({ type: "session.opened", engine: "live" }));
await arcStep("listening", () => emit({ type: "listening.started", engine: "live" }));
await arcStep("user-turn", () => emit({ type: "user-turn.final", text: "How is Reliance doing?" }));
await arcStep("thinking", () => emit({ type: "thinking.started", reason: "answering" }));
await emit({ type: "tool-call.started", name: "getFundamentals" });
await sleep(450); // wall-clock 300 ms minimum hold, then pump
await arcStep("researching", async () => {}, 3);
await arcStep("tool-finished-thinking", () => emit({ type: "tool-call.finished", name: "getFundamentals" }));
await arcStep("speaking-explaining", () => emit({ type: "model-speech.started", path: "live" }));
await arcStep("listening-again", () => emit({ type: "model-speech.ended", path: "live" }));
await arcStep("research-ready-positive", () => emit({ type: "research-ready" }), 6);
await arcStep("warning-error", () => emit({ type: "warning", kind: "mic-denied" }), 6);
// Goodbye: sample the dissolve while the one-shot owns the pose.
await emit({ type: "session.ended", reason: "user" });
await c.pump(5);
const gbMid = await c.evalJs(`window.__AURI_V3_PROBE__.debugInfo`);
arc.push({ label: "goodbye-mid", state: gbMid.state, oneShot: gbMid.oneShot, dissolve: +gbMid.dissolve.toFixed(2) });
await c.shot("13-goodbye-mid.png");
console.log("arc goodbye-mid:", JSON.stringify(arc[arc.length - 1]));
await c.pump(12);
const gbEnd = await c.evalJs(`window.__AURI_V3_PROBE__.debugInfo`);
arc.push({ label: "goodbye-end", state: gbEnd.state, oneShot: gbEnd.oneShot, dissolve: +gbEnd.dissolve.toFixed(2) });
console.log("arc goodbye-end:", JSON.stringify(arc[arc.length - 1]));
await arcStep("sleeping", () => emit({ type: "session.ended", reason: "idle" }), 5);
const sleepInfo = await c.evalJs(`window.__AURI_V3_PROBE__.debugInfo`);
report.events.sleepingBlink = {
  blinkL: sleepInfo.morphs["AuriEye_L.blink"], blinkR: sleepInfo.morphs["AuriEye_R.blink"],
};
console.log("sleeping blink morphs:", JSON.stringify(report.events.sleepingBlink));
await arcStep("wake", () => emit({ type: "wake" }), 5);
report.events.arc = arc;

// --- oscillator speech probe (RMS → mouth) ---
await c.evalJs(`window.__AURI_V3_PROBE__.startOscSpeech()`);
const mouthSamples = [];
for (let i = 0; i < 14; i++) {
  await c.pump(1);
  const info = await c.evalJs(`window.__AURI_V3_PROBE__.debugInfo`);
  mouthSamples.push({ mouth: info.mouth, rms: info.rms, path: info.activePath });
  await sleep(150);
}
await c.evalJs(`window.__AURI_V3_PROBE__.stopOscSpeech()`);
await c.pump(4);
const oscEnd = await c.evalJs(`window.__AURI_V3_PROBE__.debugInfo`);
const mouthVals = mouthSamples.map((s) => s.mouth);
const rmsVals = mouthSamples.map((s) => s.rms).filter((r) => r !== null);
const mean = (a) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
const std = (a) => Math.sqrt(mean(a.map((v) => (v - mean(a)) ** 2)));
report.speech.oscillator = {
  samples: mouthSamples,
  mouthMax: +Math.max(...mouthVals).toFixed(3),
  mouthMean: +mean(mouthVals).toFixed(3),
  mouthStd: +std(mouthVals).toFixed(3),
  rmsMax: rmsVals.length ? +Math.max(...rmsVals).toFixed(4) : null,
  rmsSamples: rmsVals.length,
  mouthAfterStop: oscEnd.mouth,
};
console.log("oscillator:", JSON.stringify({ mouthMax: report.speech.oscillator.mouthMax, mouthStd: report.speech.oscillator.mouthStd, rmsMax: report.speech.oscillator.rmsMax, mouthAfterStop: report.speech.oscillator.mouthAfterStop }));

// --- word-boundary probe (speech-synthesis path) ---
await c.evalJs(`window.__AURI_V3_PROBE__.simulateWords()`);
const wordSamples = [];
for (let i = 0; i < 16; i++) {
  await c.pump(1);
  const info = await c.evalJs(`window.__AURI_V3_PROBE__.debugInfo`);
  const vis = ["AA", "EE", "IH", "OO", "UU", "MBP", "FV"].map((v) => info.morphs[`AuriMouth.${v}`] ?? 0);
  wordSamples.push({ mouth: info.mouth, visMax: Math.max(...vis), path: info.activePath });
  await sleep(200);
}
const wordMouthMax = Math.max(...wordSamples.map((s) => s.mouth));
const wordVisMax = Math.max(...wordSamples.map((s) => s.visMax));
report.speech.words = { samples: wordSamples, mouthMax: +wordMouthMax.toFixed(3), visMax: +wordVisMax.toFixed(3) };
console.log("words:", JSON.stringify({ mouthMax: report.speech.words.mouthMax, visMax: report.speech.words.visMax }));

await c.shot("16-final.png");
report.consoleErrors = c.consoleErrors;
report.failedResponses = c.failedResponses;
ws.close();
chrome.kill();

console.log("console errors/warnings:", JSON.stringify(report.consoleErrors.slice(0, 20)));
console.log("failed responses:", JSON.stringify(report.failedResponses));

// ------------------------------------------------------------------ hero
const chrome2 = launchChrome("390,844");
const ws2 = await connectPage();
const h = await makeClient(ws2);
await h.send("Runtime.enable");
await h.send("Page.enable");
await h.send("Page.navigate", { url: `${BASE}/app` });
await sleep(4000);
for (let i = 0; i < 40; i++) {
  const v = await h.evalJs(`!!document.querySelector('[data-testid="genie-hero-mascot"]')`);
  if (v === true) break;
  await sleep(1000);
}
const heroClosed = await h.evalJs(`(() => {
  const m = document.querySelector('[data-testid="genie-hero-mascot"]');
  const diag = document.querySelector('[data-testid="auri-diag"]');
  const canvas = document.querySelector('[data-auri-tier] canvas');
  return {
    mascotClass: m ? m.className : null,
    hasDiag: !!diag,
    hasCanvas: !!canvas,
    tier: document.querySelector('[data-auri-tier]')?.getAttribute('data-auri-tier') ?? null,
  };
})()`);
report.hero.browsing = heroClosed;
console.log("hero browsing:", JSON.stringify(heroClosed));
await h.shot("20-hero-browsing-390.png");
// Open the Genie panel via the fab, then check the mascot expands.
await h.evalJs(`document.querySelector('[data-testid="genie-fab"]')?.click()`);
await sleep(3000);
const heroOpen = await h.evalJs(`(() => {
  const m = document.querySelector('[data-testid="genie-hero-mascot"]');
  const panel = document.querySelector('[data-testid="genie-panel"]');
  return {
    mascotClass: m ? m.className : null,
    panelOpen: !!panel,
    panelText: panel ? panel.textContent.slice(0, 120) : null,
  };
})()`);
report.hero.panelOpen = heroOpen;
console.log("hero panel open:", JSON.stringify(heroOpen));
await h.shot("21-hero-panel-open-390.png");
report.hero.consoleErrors = h.consoleErrors;
report.hero.failedResponses = h.failedResponses;
ws2.close();
chrome2.kill();

fs.writeFileSync(path.join(OUT, "probe-report.json"), JSON.stringify(report, null, 2));
console.log("DONE — report at", path.join(OUT, "probe-report.json"));
