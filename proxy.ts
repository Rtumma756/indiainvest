import { NextResponse, type NextRequest } from "next/server";
import {
  MAX_MUTATING_BODY_BYTES,
  contentLengthExceeds,
  isCrossSiteRequest,
  isMutatingMethod,
} from "./lib/request-guard";

/**
 * Two jobs, one proxy:
 *
 * 1. CSP nonce (Dec 25, 2026, Preview only) — replaces the static
 *    'unsafe-inline' script/style allowances from the Dec 21 audit
 *    CSP (previously in next.config.ts) with a per-request nonce:
 *     - script-src: 'self' + nonce + 'strict-dynamic' +
 *       'wasm-unsafe-eval' (Draco decoder WASM for the AURI 3D
 *       model; no general 'unsafe-eval' — dev-only exception below,
 *       Next dev tooling needs eval, production never gets it).
 *       Next stamps the nonce on its bootstrap/hydration inline
 *       scripts and chunk tags; app/layout.tsx stamps it on the
 *       inline theme script. strict-dynamic lets trusted scripts
 *       load further chunks (Turbopack runtime, lazy 3D/Genie).
 *     - style-src: 'self' + nonce covers stylesheet <link>/<style>
 *       elements. React inline `style={{...}}` props render as
 *       style ATTRIBUTES, which a nonce cannot authorise, so the
 *       narrow style-src-attr 'unsafe-inline' remains for
 *       attributes only — it does not permit injected <style>
 *       elements. Recorded as the residual in QUALITY-BAR.md.
 *     - worker-src / worklet-src blob:: DRACOLoader spawns its
 *       decoder from a Blob URL; Genie Live loads its AudioWorklet
 *       capture processor from a Blob URL (lib/genie-live.ts).
 *     - connect-src generativelanguage.googleapis.com (https + wss):
 *       the browser-side Gemini Live session (Talk) connects
 *       directly with the short-lived ephemeral token. All market
 *       data goes through same-origin /api/* routes.
 *     - img/media data: + blob: — generated previews and TTS/voice
 *       playback buffers.
 *    The nonce is forwarded as the x-nonce request header and the
 *    CSP is set on the request headers too, which is how Next picks
 *    the nonce up for the scripts/styles it renders. Reading
 *    headers() in the root layout opts pages into dynamic rendering
 *    so the nonce is stamped per request (a prerendered shell
 *    carries no nonce attributes and would be blocked).
 *
 * 2. Audit guard (Dec 21, 2026) for mutating API requests:
 *     - cross-site / same-site POST|PUT|PATCH|DELETE -> 403
 *       (Sec-Fetch-Site + Origin-vs-Host, see lib/request-guard.ts)
 *     - declared Content-Length over the cap -> 413 before the
 *       route reads anything (routes re-check while streaming)
 *    Read-only GET APIs pass through untouched. No Bearer/webhook
 *    exemption exists because no such route exists.
 */
export function proxy(req: NextRequest) {
  if (req.nextUrl.pathname.startsWith("/api/") && isMutatingMethod(req.method)) {
    if (isCrossSiteRequest(req)) {
      return NextResponse.json(
        { error: "cross_site_blocked" },
        { status: 403 },
      );
    }
    if (contentLengthExceeds(req.headers, MAX_MUTATING_BODY_BYTES)) {
      return NextResponse.json(
        { error: "payload_too_large" },
        { status: 413 },
      );
    }
  }

  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const isDev = process.env.NODE_ENV === "development";

  const csp = [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' 'wasm-unsafe-eval'${isDev ? " 'unsafe-eval'" : ""}`,
    `style-src 'self' 'nonce-${nonce}'`,
    "style-src-attr 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "media-src 'self' data: blob:",
    "worker-src 'self' blob:",
    "worklet-src 'self' blob:",
    "connect-src 'self' https://generativelanguage.googleapis.com wss://generativelanguage.googleapis.com",
    "manifest-src 'self'",
  ].join("; ");

  const requestHeaders = new Headers(req.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);

  const res = NextResponse.next({ request: { headers: requestHeaders } });
  res.headers.set("Content-Security-Policy", csp);
  return res;
}

export const config = {
  matcher: [
    /*
     * All routes except Next static/image assets and public files
     * with an extension (Draco WASM/JS, model, favicon, manifest) —
     * those need no CSP and skipping them keeps the nonce off
     * cacheable assets. /api/* is included so the mutating-request
     * guard above still runs there. Prefetch requests are skipped
     * so a prefetched shell never carries a stale nonce.
     */
    {
      source: "/((?!_next/static|_next/image|favicon.ico|.*\\..*).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
