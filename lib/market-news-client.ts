/**
 * Client-side market-news access — cached fetch + in-flight dedupe.
 * Mirrors lib/fundamentals-client.ts. Only successful results are cached;
 * a failed fetch is never cached, so a later visit retries the feed.
 */
import type { MarketNewsResult } from "./market-news";

const cache = new Map<string, { at: number; data: MarketNewsResult }>();
const inflight = new Map<string, Promise<MarketNewsResult | null>>();
const TTL_MS = 15 * 60 * 1000;
const KEY = "market";

export async function fetchMarketNewsCached(): Promise<MarketNewsResult | null> {
  const hit = cache.get(KEY);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.data;
  const pending = inflight.get(KEY);
  if (pending) return pending;
  const p = (async (): Promise<MarketNewsResult | null> => {
    try {
      const fr = await fetch("/api/market-news");
      if (!fr.ok) return null;
      const data = (await fr.json()) as MarketNewsResult;
      if (!data.items?.length) return null;
      cache.set(KEY, { at: Date.now(), data });
      return data;
    } catch {
      return null;
    }
  })();
  inflight.set(KEY, p);
  try {
    return await p;
  } finally {
    inflight.delete(KEY);
  }
}
