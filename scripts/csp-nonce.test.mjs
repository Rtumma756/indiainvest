#!/usr/bin/env node
/**
 * CSP nonce probe (Dec 25, 2026): per-request nonce CSP with no
 * 'unsafe-inline' in script-src/style-src (only the narrow
 * style-src-attr allowance for React style attributes), nonce attrs
 * in served HTML match the header nonce (incl. the inline theme
 * script), nonce rotates, hydration works with no CSP violations,
 * Beta/paper-only/never-advice + Genie Talk copy intact, overflow 0
 * at 390/1280. Never mints a token or spends quota.
 *
 *   BASE_URL=http://localhost:3212 node scripts/csp-nonce.test.mjs
 */
import { createRequire } from "node:module";
const require = createRequire("/home/hatch/workspace/.pwtest/package.json");
const { chromium } = require("playwright");
const BASE = (process.env.BASE_URL || "http://localhost:3212").replace(/\/$/, "");
const results = [];
const check = (n, ok, d = "") => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${n}${d ? " — " + d : ""}`); };
const nonceOf = (csp) => (csp.match(/'nonce-([^']+)'/) || [])[1] || "";
const directive = (csp, name) =>
  (csp.split(";").map((s) => s.trim()).find((s) => s.startsWith(name + " ")) || "");

for (const path of ["/", "/app"]) {
  const r = await fetch(BASE + path);
  const csp = r.headers.get("content-security-policy") || "";
  const html = await r.text();
  check(`${path} 200 + CSP`, r.status === 200 && !!csp, String(r.status));
  check(`${path} script-src nonce+strict-dynamic+wasm, no unsafe-inline/eval`,
    directive(csp, "script-src").includes("'nonce-") &&
    directive(csp, "script-src").includes("'strict-dynamic'") &&
    directive(csp, "script-src").includes("'wasm-unsafe-eval'") &&
    !directive(csp, "script-src").includes("unsafe-inline") &&
    !/\s'unsafe-eval'/.test(directive(csp, "script-src")),
    directive(csp, "script-src"));
  check(`${path} style-src nonce, no unsafe-inline`,
    directive(csp, "style-src").includes("'nonce-") &&
    !directive(csp, "style-src").includes("unsafe-inline"));
  check(`${path} only style-src-attr keeps unsafe-inline`,
    directive(csp, "style-src-attr") === "style-src-attr 'unsafe-inline'");
  const n = nonceOf(csp);
  const attrs = [...html.matchAll(/nonce="([^"]+)"/g)].map((m) => m[1]);
  check(`${path} HTML nonce attrs match header`, attrs.length >= 5 && attrs.every((a) => a === n),
    `${attrs.length} attrs`);
  check(`${path} no bare <script>`, !html.includes("<script>"));
  check(`${path} Gemini connect + worker/worklet blob kept`,
    csp.includes("wss://generativelanguage.googleapis.com") &&
    csp.includes("worker-src 'self' blob:") && csp.includes("worklet-src 'self' blob:"));
}
const a = await fetch(BASE + "/"); const na = nonceOf(a.headers.get("content-security-policy") || ""); await a.text();
const b = await fetch(BASE + "/"); const nb = nonceOf(b.headers.get("content-security-policy") || ""); await b.text();
check("nonce rotates per request", !!na && na !== nb);

const browser = await chromium.launch();
for (const w of [390, 1280]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: 900 } });
  const page = await ctx.newPage();
  const violations = []; const errors = [];
  page.on("console", (m) => {
    const t = m.text();
    if (/content security policy|refused to (execute|apply|load)/i.test(t)) violations.push(t.slice(0, 160));
    // 'worklet-src' warning is pre-existing (prod CSP carries it too;
    // Chromium does not recognise the directive, worker-src covers it).
    else if (m.type() === "error" && !t.startsWith("Failed to load resource") && !t.includes("Unrecognized Content-Security-Policy directive 'worklet-src'")) errors.push(t.slice(0, 160));
  });
  page.on("pageerror", (e) => errors.push(e.message.slice(0, 160)));
  await page.goto(BASE + "/", { waitUntil: "commit", timeout: 60000 });
  await page.waitForTimeout(2500);
  const m = await page.evaluate(() => ({
    overflow: document.documentElement.scrollWidth - window.innerWidth,
    text: document.body.innerText,
    theme: document.documentElement.getAttribute("data-bs-theme"),
    buttons: document.querySelectorAll("button").length,
  }));
  check(`w=${w} overflow 0`, m.overflow === 0, `overflow=${m.overflow}`);
  check(`w=${w} Beta/paper/never-advice labels`,
    m.text.includes("Beta") && /paper trading only/i.test(m.text) && /never (investment )?advice/i.test(m.text));
  check(`w=${w} theme script ran (data-bs-theme set)`, ["light", "dark"].includes(m.theme), String(m.theme));
  check(`w=${w} Genie copy present`, /ask genie|auri/i.test(m.text));
  check(`w=${w} no CSP violations`, violations.length === 0, violations.join(" ;; "));
  check(`w=${w} no pageerrors`, errors.length === 0, errors.join(" ;; "));
  check(`w=${w} interactive elements rendered`, m.buttons > 3, `${m.buttons} buttons`);
  await ctx.close();
}
await browser.close();
const passed = results.filter(Boolean).length;
console.log(`CSP NONCE PROBE ${passed}/${results.length}`);
process.exit(passed === results.length ? 0 : 1);
