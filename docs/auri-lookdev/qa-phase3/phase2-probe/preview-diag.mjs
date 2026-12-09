// One-off diagnostic: load the Preview diag page in headless Chromium
// and dump console output, failed requests, and probe-hook state.
// Scratch — not part of the probe suite.
import { execFile } from "node:child_process";
import WebSocket from "ws";

const CHROME = "/home/hatch/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome";
const PORT = 9234;
const URL = process.argv[2] || "https://indiainvest-r3f0zvegc-rtumma756.vercel.app/auri-v3-preview";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function getJson(url) {
  const res = await fetch(url);
  return res.json();
}
const args = [
  "--headless=new", `--remote-debugging-port=${PORT}`, "--no-sandbox",
  "--window-size=800,1000", "--use-angle=swiftshader", "about:blank",
];
if (process.env.PROBE_PROXY) {
  args.splice(2, 0, `--proxy-server=${process.env.PROBE_PROXY}`);
  args.splice(2, 0, "--ignore-certificate-errors");
}
console.log("proxy:", process.env.PROBE_PROXY ? "set" : "unset");
console.log("chrome args:", JSON.stringify(args));
const chrome = execFile(CHROME, args, () => {});
let targets;
for (let i = 0; i < 30; i++) {
  try { targets = await getJson(`http://localhost:${PORT}/json/list`); break; }
  catch { await sleep(500); }
}
const page = targets.find((t) => t.type === "page");
const ws = new WebSocket(page.webSocketDebuggerUrl, { perMessageDeflate: false });
await new Promise((r) => ws.on("open", r));
let id = 0;
const pending = new Map();
const send = (method, params = {}) => new Promise((resolve) => {
  const mid = ++id;
  pending.set(mid, resolve);
  ws.send(JSON.stringify({ id: mid, method, params }));
});
const consoleMsgs = [];
const failed = [];
ws.on("message", (data) => {
  const msg = JSON.parse(data.toString());
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg.result); pending.delete(msg.id); }
  if (msg.method === "Runtime.consoleAPICalled") {
    consoleMsgs.push(`${msg.params.type.toUpperCase()}: ${msg.params.args.map((a) => a.value ?? a.description ?? "").join(" ")}`.slice(0, 300));
  }
  if (msg.method === "Runtime.exceptionThrown") {
    consoleMsgs.push(`EXCEPTION: ${JSON.stringify(msg.params.exceptionDetails).slice(0, 500)}`);
  }
  if (msg.method === "Network.loadingFailed") {
    failed.push(`loadingFailed: ${msg.params.errorText}`);
  }
  if (msg.method === "Network.responseReceived" && msg.params.response.status >= 400) {
    failed.push(`${msg.params.response.status} ${msg.params.response.url}`);
  }
});
const evalJs = async (expr) => {
  const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true });
  return r?.result?.value;
};
await send("Runtime.enable");
await send("Page.enable");
await send("Network.enable");
await send("Page.navigate", { url: URL });
for (let i = 0; i < 9; i++) {
  await sleep(5000);
  const hook = await evalJs(`!!(window.__AURI_V3_PROBE__ && window.__AURI_V3_PROBE__.debugInfo)`);
  const title = await evalJs(`document.title`);
  const bodyLen = await evalJs(`document.body.innerText.length`);
  console.log(`t+${(i + 1) * 5}s hook=${hook} title=${JSON.stringify(title)} bodyTextLen=${bodyLen}`);
  if (hook) break;
}
console.log("--- console ---");
consoleMsgs.slice(0, 30).forEach((m) => console.log(m));
console.log("--- failed responses ---");
failed.slice(0, 20).forEach((m) => console.log(m));
console.log("--- resources ---");
const res = await evalJs(`performance.getEntriesByType('resource').map(e => e.name.split('/').pop() + ' ' + e.transferSize).join('\\n')`);
console.log(res);
chrome.kill();
process.exit(0);
