#!/usr/bin/env node
/**
 * Security-audit guards (Dec 21, 2026): CSRF Origin/Sec-Fetch-Site,
 * request body caps, security headers/CSP, overflow + touch targets,
 * honest Beta/signals-paper/never-advice labels.
 *
 *   node scripts/security-audit.test.mjs            # unit + static
 *   BASE_URL=https://<preview> node scripts/security-audit.test.mjs
 *                                                   # + live probes
 *
 * Live probes never mint a token or spend TTS quota: the same-origin
 * check uses an unknown model (400 before any upstream call) and the
 * oversize/cross-site checks are refused before the route runs.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  MAX_MUTATING_BODY_BYTES,
  MAX_TOKEN_BODY_BYTES,
  contentLengthExceeds,
  isCrossSiteRequest,
  readBodyCapped,
} from "../lib/request-guard.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => readFileSync(join(ROOT, rel), "utf8");

let pass = 0;
let fail = 0;
function check(id, ok, detail = "") {
  if (ok) {
    pass++;
    console.log(`  PASS ${id}`);
  } else {
    fail++;
    console.log(`  FAIL ${id}${detail ? ` — ${detail}` : ""}`);
  }
}

const req = (method, headers) => ({
  method,
  url: "https://indiainvest.example/api/genie-tts",
  headers: new Headers(headers),
});

// ------------------------------------------------------------ CSRF unit
console.log("CSRF guard (lib/request-guard.ts)");
check("csrf-cross-site-fetch-site", isCrossSiteRequest(req("POST", { "sec-fetch-site": "cross-site" })));
check("csrf-same-site-fetch-site", isCrossSiteRequest(req("POST", { "sec-fetch-site": "same-site" })));
check("csrf-same-origin-allowed", !isCrossSiteRequest(req("POST", { "sec-fetch-site": "same-origin", origin: "https://indiainvest.example", host: "indiainvest.example" })));
check("csrf-foreign-origin", isCrossSiteRequest(req("POST", { origin: "https://evil.example", host: "indiainvest.example" })));
check("csrf-null-origin", isCrossSiteRequest(req("POST", { origin: "null", host: "indiainvest.example" })));
check("csrf-matching-origin-allowed", !isCrossSiteRequest(req("POST", { origin: "https://indiainvest.example", host: "indiainvest.example" })));
check("csrf-no-origin-no-fetch-site-allowed", !isCrossSiteRequest(req("POST", { host: "indiainvest.example" })));
check("csrf-get-never-blocked", !isCrossSiteRequest(req("GET", { "sec-fetch-site": "cross-site", origin: "https://evil.example", host: "indiainvest.example" })));
check("csrf-put-blocked", isCrossSiteRequest(req("PUT", { "sec-fetch-site": "cross-site" })));
check("csrf-delete-blocked", isCrossSiteRequest(req("DELETE", { origin: "https://evil.example", host: "indiainvest.example" })));
check(
  "csrf-no-bearer-exemption",
  isCrossSiteRequest(req("POST", { "sec-fetch-site": "cross-site", authorization: "Bearer anything" })),
  "no route validates a bearer token, so the header must not bypass",
);

// -------------------------------------------------------- body-cap unit
console.log("Body caps");
check("cap-mutating-16k", MAX_MUTATING_BODY_BYTES === 16 * 1024);
check("cap-token-4k", MAX_TOKEN_BODY_BYTES === 4 * 1024);
check("cap-content-length-over", contentLengthExceeds(new Headers({ "content-length": "16385" }), MAX_MUTATING_BODY_BYTES));
check("cap-content-length-at", !contentLengthExceeds(new Headers({ "content-length": "16384" }), MAX_MUTATING_BODY_BYTES));
check("cap-content-length-absent", !contentLengthExceeds(new Headers(), MAX_MUTATING_BODY_BYTES));
{
  const small = await readBodyCapped(
    new Request("https://x.example/api/a", { method: "POST", body: JSON.stringify({ model: "gemini-4-live" }) }),
    MAX_TOKEN_BODY_BYTES,
  );
  check("cap-read-small-ok", small.ok && small.text.includes("gemini-4-live"));
  const big = await readBodyCapped(
    new Request("https://x.example/api/a", { method: "POST", body: "x".repeat(MAX_MUTATING_BODY_BYTES + 1) }),
    MAX_MUTATING_BODY_BYTES,
  );
  check("cap-read-oversize-refused", !big.ok && big.reason === "too_large");
  const empty = await readBodyCapped(
    new Request("https://x.example/api/a", { method: "POST" }),
    MAX_TOKEN_BODY_BYTES,
  );
  check("cap-read-empty-ok", empty.ok && empty.text === "");
}

// ------------------------------------------------------------- static
console.log("Static wiring");
const nextConfig = read("next.config.ts");
check("headers-powered-by-off", nextConfig.includes("poweredByHeader: false"));
check("headers-all-routes", nextConfig.includes('source: "/:path*"'));
for (const h of [
  "X-Content-Type-Options",
  "X-Frame-Options",
  "Referrer-Policy",
  "Permissions-Policy",
  "Cross-Origin-Opener-Policy",
  "Cross-Origin-Resource-Policy",
]) {
  check(`headers-${h.toLowerCase()}`, nextConfig.includes(h));
}
check("csp-mic-self-only", nextConfig.includes("microphone=(self)") && nextConfig.includes("camera=()"));
check("permissions-policy-broad-deny-r7", nextConfig.includes("camera=(), microphone=(self), geolocation=(), payment=(), usb=(), bluetooth=(), serial=(), midi=(), display-capture=()"));
check("genie-api-no-store-r7", nextConfig.includes('source: "/api/genie-live-token"') && nextConfig.includes('source: "/api/genie-tts"') && nextConfig.includes('{ key: "Cache-Control", value: "no-store" }'));
check("market-api-not-blanket-no-store-r7", !nextConfig.includes('source: "/api/:path*"'));

// CSP nonce round (Dec 25, 2026): CSP lives in proxy.ts with a
// per-request nonce; script-src/style-src must not regain
// 'unsafe-inline' (only style-src-attr may carry it).
const proxy = read("proxy.ts");
check("headers-content-security-policy", proxy.includes('"Content-Security-Policy"'));
check("csp-default-self", proxy.includes("default-src 'self'"));
check("csp-frame-ancestors-none", proxy.includes("frame-ancestors 'none'"));
check("csp-object-none", proxy.includes("object-src 'none'"));
check("csp-script-nonce-strict-dynamic", /script-src[^`\n]*'nonce-\$\{nonce\}' 'strict-dynamic'/.test(proxy));
check("csp-style-nonce", /style-src 'self' 'nonce-\$\{nonce\}'/.test(proxy));
check("csp-no-unsafe-inline-script-style",
  !/script-src[^`\n]*unsafe-inline/.test(proxy) &&
  !/`style-src [^`\n]*unsafe-inline/.test(proxy));
check("csp-style-attr-only-unsafe-inline", proxy.includes("style-src-attr 'unsafe-inline'"));
check("csp-no-unsafe-eval", /script-src[^`\n]*'wasm-unsafe-eval'/.test(proxy) && !/script-src[^`\n]*\s'unsafe-eval'/.test(proxy.replace("${isDev ? \" 'unsafe-eval'\" : \"\"}", "")));
check("csp-gemini-live-connect", proxy.includes("wss://generativelanguage.googleapis.com"));
check("proxy-nonce-forwarded", proxy.includes('"x-nonce"'));
check("proxy-api-guard", proxy.includes('pathname.startsWith("/api/")'));
check("proxy-403", proxy.includes("status: 403"));
check("proxy-413", proxy.includes("status: 413"));
const layout = read("app/layout.tsx");
check("layout-theme-script-nonce", layout.includes("nonce={nonce}"));

const tokenRoute = read("app/api/genie-live-token/route.ts");
const ttsRoute = read("app/api/genie-tts/route.ts");
check("route-token-capped", tokenRoute.includes("readBodyCapped(req, MAX_TOKEN_BODY_BYTES)"));
check("route-tts-capped", ttsRoute.includes("readBodyCapped(req, MAX_MUTATING_BODY_BYTES)"));
check("route-token-413", tokenRoute.includes("payload_too_large"));
check("route-tts-413", ttsRoute.includes("payload_too_large"));

const globals = read("app/globals.css");
check("css-overflow-clip", globals.includes("overflow-x: clip"));
check("css-touch-44", globals.includes("min-height: 44px"));

const shell = read("components/AuriShell.tsx");
check("label-beta", shell.includes("<li>Beta</li>"));
check("label-paper-only", shell.includes("Paper trading only"));
check("label-never-advice", shell.includes("Never investment advice"));
check("label-signals", shell.includes("signals and paper trading only, never advice"));
const i18n = read("lib/i18n.ts");
check("label-talk-only", i18n.includes("Genie is Talk-only"));
check("label-disclaimer", i18n.includes("Not investment advice") && i18n.includes("Paper trading only — no live orders, no broker connected."));
const genieLive = read("lib/genie-live.ts");
check("label-reconnect-before-9", genieLive.includes("LIVE_MAX_SESSION_MS = 9 * 60 * 1000"));
check(
  "label-no-15min-cap-claim",
  !/15[ -]min(ute)? (cap|limit|session)/i.test(shell + i18n + genieLive),
);

// --------------------------------------------------------------- live
const BASE_URL = (process.env.BASE_URL || "").replace(/\/$/, "");
if (BASE_URL) {
  console.log(`Live probes — ${BASE_URL}`);
  const home = await fetch(`${BASE_URL}/`);
  const html = await home.text();
  check("live-home-200", home.status === 200, `status ${home.status}`);
  const liveCsp = home.headers.get("content-security-policy") || "";
  check("live-csp", liveCsp.includes("default-src 'self'"));
  const liveNonce = (liveCsp.match(/'nonce-([^']+)'/) || [])[1] || "";
  check("live-csp-nonce", !!liveNonce && liveCsp.includes("'strict-dynamic'"));
  check("live-csp-no-unsafe-inline-script-style",
    !/script-src[^;]*unsafe-inline/.test(liveCsp) && !/style-src [^;]*unsafe-inline/.test(liveCsp));
  check("live-html-nonce-attrs", !!liveNonce && html.includes(`nonce="${liveNonce}"`) && !html.includes("<script>"));
  check("live-nosniff", home.headers.get("x-content-type-options") === "nosniff");
  check("live-frame-deny", home.headers.get("x-frame-options") === "DENY");
  check("live-referrer", !!home.headers.get("referrer-policy"));
  check("live-permissions", (home.headers.get("permissions-policy") || "").includes("microphone=(self)"));
  check("live-no-powered-by", !home.headers.get("x-powered-by"));
  check("live-label-beta", html.includes("Beta"));
  check("live-label-paper", html.includes("Paper trading only"));
  check("live-label-never-advice", html.includes("Never investment advice"));

  for (const path of ["/api/genie-live-token", "/api/genie-tts"]) {
    const cross = await fetch(`${BASE_URL}${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "https://evil.example",
        "sec-fetch-site": "cross-site",
      },
      body: JSON.stringify({ model: "nope", text: "hi", lang: "en" }),
    });
    check(`live-cross-site-403 ${path}`, cross.status === 403, `status ${cross.status}`);
    const big = await fetch(`${BASE_URL}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: "x".repeat(MAX_MUTATING_BODY_BYTES + 1024) }),
    });
    check(`live-oversize-413 ${path}`, big.status === 413, `status ${big.status}`);
  }
  // Same-origin shape passes the guard and reaches route validation:
  // unknown model -> 400, no token minted, no upstream call.
  const sameOrigin = await fetch(`${BASE_URL}/api/genie-live-token`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: BASE_URL,
      "sec-fetch-site": "same-origin",
    },
    body: JSON.stringify({ model: "not-a-model" }),
  });
  check("live-same-origin-reaches-route", sameOrigin.status === 400, `status ${sameOrigin.status}`);
} else {
  console.log("Live probes skipped (set BASE_URL to a Preview URL)");
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
