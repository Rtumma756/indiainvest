/**
 * Client-side fundamentals access — cached fetch + cache warming.
 *
 * The server route (/api/fundamentals) caches for 1 hour, but the first
 * call for a symbol still pays the full Screener.in + Google News round
 * trip (seconds to tens of seconds), which made the Compare table sit
 * at "Not available" for ~a minute on first open. Two mitigations:
 *
 *  - Warming: as soon as a stock is added to the compare tray, its
 *    fundamentals fetch starts in the background, so by the time the
 *    user opens Compare the server cache is already warm.
 *  - Client cache + in-flight dedupe: repeat visits (e.g. Refresh
 *    comparison) reuse a fresh-enough result instead of re-fetching.
 *
 * Only successful (non-null) results are cached — a failed fetch is
 * never cached, so Retry always hits the server again.
 */
import type { Fundamentals } from "./fundamentals";

const cache = new Map<string, { at: number; data: Fundamentals }>();
const inflight = new Map<string, Promise<Fundamentals | null>>();
const TTL_MS = 15 * 60 * 1000;

export async function fetchFundamentalsCached(yahoo: string, name: string): Promise<Fundamentals | null> {
  const key = yahoo.toUpperCase();
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.data;
  const pending = inflight.get(key);
  if (pending) return pending;
  const p = (async (): Promise<Fundamentals | null> => {
    try {
      const fr = await fetch(`/api/fundamentals?symbol=${encodeURIComponent(yahoo)}&name=${encodeURIComponent(name)}`);
      if (!fr.ok) return null;
      const data = (await fr.json()) as Fundamentals;
      cache.set(key, { at: Date.now(), data });
      return data;
    } catch {
      return null;
    }
  })();
  inflight.set(key, p);
  try {
    return await p;
  } finally {
    inflight.delete(key);
  }
}

/** Fire-and-forget warm: start the fetch now, ignore the result. */
export function warmFundamentals(yahoo: string, name: string): void {
  void fetchFundamentalsCached(yahoo, name);
}

/** Every fresh-enough cached result. A screen can only honestly cover
 * these stocks — fundamentals are fetched on demand, never for the
 * whole 200-stock universe at once. */
export function listCachedFundamentals(): Fundamentals[] {
  const now = Date.now();
  const out: Fundamentals[] = [];
  for (const hit of cache.values()) {
    if (now - hit.at < TTL_MS) out.push(hit.data);
  }
  return out;
}
