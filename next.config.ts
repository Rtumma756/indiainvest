import type { NextConfig } from "next";

/**
 * Security headers (audit, Dec 21, 2026) on every route.
 *
 * CSP nonce round (Dec 25, 2026): the Content-Security-Policy itself
 * now lives in proxy.ts, which mints a per-request nonce so
 * script-src and style-src no longer need 'unsafe-inline' (only the
 * narrow style-src-attr allowance for React style attributes
 * remains). See proxy.ts for the per-directive rationale
 * (wasm-unsafe-eval for Draco, blob workers/worklets, Gemini Live
 * connect-src). The static headers below stay here so every route —
 * including static assets the proxy matcher skips — still carries
 * them:
 *  - frame-ancestors 'none' (in the CSP) + X-Frame-Options DENY:
 *    the app is never framed (the Capacitor shell loads top-level).
 *  - Permissions-Policy keeps microphone=(self) — Genie Talk needs
 *    it — and denies camera/geolocation/payment/usb outright.
 */
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value:
      "camera=(), geolocation=(), payment=(), usb=(), microphone=(self)",
  },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  turbopack: {
    // AURI bundle trim (Phase 3, Dec 9, 2026): the bare `three`
    // specifier resolves to the generated minimal barrel
    // (lib/three-minimal.js — see
    // docs/auri-lookdev/qa-phase3/three-barrel-gen.mjs), which
    // re-exports only the 82 names this app uses at runtime. The
    // stock three.module.js bundles the WebGPU renderer, the TSL/node
    // system, audio, sprites, LOD and Raycaster — none of which AURI
    // uses — and Turbopack cannot tree-shake that single-module build
    // (measured: named imports still shipped the full 188 KB gzip
    // chunk). The barrel keeps one three instance for every consumer
    // (GLTFLoader, the AURI stage, the lookdev page), so instanceof
    // checks still hold. Regenerate the barrel after any three
    // upgrade or new three import.
    resolveAlias: {
      three: "./lib/three-minimal.js",
    },
  },
};

export default nextConfig;
