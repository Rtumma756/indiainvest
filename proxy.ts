import { NextResponse, type NextRequest } from "next/server";
import {
  MAX_MUTATING_BODY_BYTES,
  contentLengthExceeds,
  isCrossSiteRequest,
  isMutatingMethod,
} from "./lib/request-guard";

/**
 * Audit guard (Dec 21, 2026) for mutating API requests:
 *  - cross-site / same-site POST|PUT|PATCH|DELETE -> 403
 *    (Sec-Fetch-Site + Origin-vs-Host, see lib/request-guard.ts)
 *  - declared Content-Length over the cap -> 413 before the route
 *    reads anything (routes re-check while streaming, so chunked
 *    bodies without a length are capped too)
 *
 * Read-only GET APIs (indices, history, fundamentals, premarket,
 * market-news, token configured-check) pass through untouched.
 * No Bearer/webhook exemption exists because no such route exists.
 */
export function proxy(req: NextRequest) {
  if (!isMutatingMethod(req.method)) return NextResponse.next();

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
  return NextResponse.next();
}

export const config = {
  matcher: "/api/:path*",
};
