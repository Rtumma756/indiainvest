import type { NextConfig } from "next";

/**
 * Security headers (audit, Dec 21, 2026) on every route.
 *
 * CSP notes — each allowance maps to a real feature, nothing wider:
 *  - script-src 'unsafe-inline': Next.js hydration payloads + the
 *    inline theme script in app/layout.tsx (no nonce plumbing yet;
 *    recorded as a residual in QA-REPORT-2026-12-21-audit.md).
 *  - 'wasm-unsafe-eval': Draco decoder WASM (public/draco/) for the
 *    AURI 3D model. No general 'unsafe-eval'.
 *  - worker-src / worklet-src blob:: DRACOLoader spawns its decoder
 *    from a Blob URL; Genie Live loads its AudioWorklet capture
 *    processor from a Blob URL (lib/genie-live.ts).
 *  - connect-src generativelanguage.googleapis.com (https + wss):
 *    the browser-side Gemini Live session (Talk) connects directly
 *    with the short-lived ephemeral token. All market data goes
 *    through same-origin /api/* routes, so nothing else is allowed.
 *  - img/media data: + blob: — generated previews and TTS/voice
 *    playback buffers. style-src 'unsafe-inline' for React inline
 *    styles (Bootstrap/Tailwind utilities are same-origin files).
 *  - frame-ancestors 'none' + X-Frame-Options DENY: the app is never
 *    framed (the Capacitor shell loads it top-level).
 *  - Permissions-Policy keeps microphone=(self) — Genie Talk needs
 *    it — and denies camera/geolocation/payment/usb outright.
 */
const contentSecurityPolicy = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "media-src 'self' data: blob:",
  "worker-src 'self' blob:",
  "worklet-src 'self' blob:",
  "connect-src 'self' https://generativelanguage.googleapis.com wss://generativelanguage.googleapis.com",
  "manifest-src 'self'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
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
