/**
 * Request guards for mutating API routes (audit, Dec 21, 2026).
 *
 * This app has no cookie/session auth and no Bearer/webhook routes —
 * the only mutating endpoints are POST /api/genie-live-token (mints a
 * single-use Gemini Live token against the free-tier quota) and
 * POST /api/genie-tts (spends free-tier TTS quota). A cross-site page
 * must not be able to drive either from a visitor's browser, so
 * mutating requests are refused (403) when the browser itself reports
 * them as cross-site / same-site (Sec-Fetch-Site) or when the Origin
 * host does not match the Host the request was sent to.
 *
 * Requests with no Origin and no Sec-Fetch-Site (curl, server-side
 * probes, native shells) are allowed: browsers always send at least
 * one of the two on a cross-site POST, so their absence is not a
 * browser CSRF vector. There is deliberately NO generic
 * "Authorization: Bearer …" exemption — no route validates a bearer
 * token, so honouring the header's mere presence would be a bypass.
 *
 * Body caps: the largest legitimate body is genie-tts
 * ({ text } capped at 3000 chars server-side; ~9 KB worst case in
 * UTF-8 for Telugu/Gujarati plus JSON overhead), so 16 KiB covers
 * every real request with headroom. The token route's body is just
 * { model } and gets a tighter 4 KiB cap at the route.
 */

export const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/** Default cap for any mutating /api/* request body. */
export const MAX_MUTATING_BODY_BYTES = 16 * 1024;
/** Tighter cap for POST /api/genie-live-token ({ model } only). */
export const MAX_TOKEN_BODY_BYTES = 4 * 1024;

export function isMutatingMethod(method: string): boolean {
  return MUTATING_METHODS.has(method.toUpperCase());
}

interface GuardRequest {
  method: string;
  url: string;
  headers: { get(name: string): string | null };
}

/**
 * True when a mutating request is reported by the browser as coming
 * from another site (or a sibling subdomain), or its Origin does not
 * match the request Host. Safe methods are never cross-site-blocked.
 */
export function isCrossSiteRequest(req: GuardRequest): boolean {
  if (!isMutatingMethod(req.method)) return false;

  const fetchSite = req.headers.get("sec-fetch-site")?.trim().toLowerCase();
  if (fetchSite === "cross-site" || fetchSite === "same-site") return true;

  const origin = req.headers.get("origin")?.trim();
  if (origin) {
    let originHost: string;
    try {
      originHost = new URL(origin).host;
    } catch {
      return true; // unparseable Origin (incl. the literal "null")
    }
    const host =
      req.headers.get("host")?.trim() ||
      (() => {
        try {
          return new URL(req.url).host;
        } catch {
          return "";
        }
      })();
    if (!host || originHost.toLowerCase() !== host.toLowerCase()) return true;
  }

  return false;
}

/** True when a declared Content-Length already exceeds the cap. */
export function contentLengthExceeds(
  headers: { get(name: string): string | null },
  capBytes: number,
): boolean {
  const raw = headers.get("content-length");
  if (!raw) return false;
  const len = Number(raw);
  return Number.isFinite(len) && len > capBytes;
}

export type CappedBody =
  | { ok: true; text: string }
  | { ok: false; reason: "too_large" };

/**
 * Read a request body with a hard byte cap, streaming so a chunked
 * body without Content-Length cannot bypass the limit. Stops reading
 * as soon as the cap is exceeded.
 */
export async function readBodyCapped(
  req: Request,
  capBytes: number,
): Promise<CappedBody> {
  if (contentLengthExceeds(req.headers, capBytes)) {
    return { ok: false, reason: "too_large" };
  }
  if (!req.body) return { ok: true, text: "" };
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > capBytes) {
      try {
        await reader.cancel();
      } catch {
        /* already closed */
      }
      return { ok: false, reason: "too_large" };
    }
    chunks.push(value);
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, text: new TextDecoder().decode(merged) };
}
