/**
 * IndiaInvest market news — the key news driving the Indian market today.
 *
 * Same source the app already uses for per-stock news tone (Google News
 * RSS, lib/fundamentals.ts): a market-level search, fetched server-side
 * through /api/market-news. Rule-based only: headlines are verbatim items
 * from the live feed, never written or invented. If the feed fails or
 * yields nothing usable, fetchMarketNews returns null and the UI says so
 * — never filler.
 *
 * Items are sorted newest-first by pubDate (the feed's own order mixes
 * relevance with recency) and exchange-homepage listings are skipped
 * (e.g. "NSE ... Live Share/Stock Market News & Updates, Quotes" —
 * a site homepage, not a news story). Headlines keep their original
 * language; only the labels around them are translated (i18n atNews*).
 */

export interface MarketNewsItem {
  title: string; // verbatim headline, trailing " - Source" stripped
  source: string; // publisher name from the feed's <source> element
  link: string; // Google News article link
  pubDate: string; // original RSS pubDate string
}

export interface MarketNewsResult {
  items: MarketNewsItem[];
  fetchedAt: string; // ISO timestamp of the fetch
}

const QUERY = "NIFTY Sensex Indian stock market";
const FEED_URL = `https://news.google.com/rss/search?q=${encodeURIComponent(QUERY)}&hl=en-IN&gl=IN&ceid=IN:en`;
const MAX_ITEMS = 3;
const CACHE_TTL_MS = 10 * 60 * 1000;

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

function cleanText(s: string): string {
  return decodeEntities(s.replace(/<[^>]*>/g, "")).replace(/\s+/g, " ").trim();
}

function stripSourceSuffix(title: string): string {
  // Google News RSS titles end with " - Source Name" (same strip as
  // fetchNewsTone in lib/fundamentals.ts); the source comes separately
  // from the <source> element.
  return title.replace(/\s+-\s+[^-]+$/, "").trim();
}

/**
 * Exchange-homepage listings, not news stories: e.g. "NSE - National
 * Stock Exchange of India Ltd: Live Share/Stock Market News & Updates,
 * Quotes- Nseindia.com". Skip them so the snapshot leads with stories.
 */
function isHomepageListing(title: string): boolean {
  return /nseindia\.com|bseindia\.com/i.test(title) || /live\s+(share|stock|market).*quotes/i.test(title);
}

function parseFeed(xml: string): MarketNewsItem[] {
  const items: (MarketNewsItem & { ts: number })[] = [];
  const seen = new Set<string>();
  for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const block = m[1];
    const titleRaw = /<title>([\s\S]*?)<\/title>/.exec(block)?.[1];
    const linkRaw = /<link>([\s\S]*?)<\/link>/.exec(block)?.[1];
    const pubRaw = /<pubDate>([\s\S]*?)<\/pubDate>/.exec(block)?.[1];
    const sourceRaw = /<source[^>]*>([\s\S]*?)<\/source>/.exec(block)?.[1];
    if (!titleRaw) continue;
    const title = stripSourceSuffix(cleanText(titleRaw));
    if (!title || title.length < 15) continue;
    if (isHomepageListing(title)) continue;
    const key = title.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const ts = pubRaw ? Date.parse(pubRaw.trim()) : NaN;
    items.push({
      title,
      source: sourceRaw ? cleanText(sourceRaw) : "Google News",
      link: linkRaw ? cleanText(linkRaw) : "",
      pubDate: pubRaw ? pubRaw.trim() : "",
      ts: Number.isFinite(ts) ? ts : 0,
    });
  }
  // Newest first — the feed order mixes relevance with recency.
  items.sort((a, b) => b.ts - a.ts);
  return items.slice(0, MAX_ITEMS).map(({ title, source, link, pubDate }) => ({ title, source, link, pubDate }));
}

let cache: { at: number; data: MarketNewsResult | null } | null = null;

async function fetchFeed(): Promise<string | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch(FEED_URL, {
      headers: { "User-Agent": UA, Accept: "application/rss+xml,application/xml;q=0.9,*/*;q=0.8" },
      signal: ctrl.signal,
    });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Never throws. Returns null when the feed fails or yields no stories. */
export async function fetchMarketNews(): Promise<MarketNewsResult | null> {
  if (cache && Date.now() - cache.at < CACHE_TTL_MS) return cache.data;
  const xml = await fetchFeed();
  const items = xml ? parseFeed(xml) : [];
  const data: MarketNewsResult | null =
    items.length > 0 ? { items, fetchedAt: new Date().toISOString() } : null;
  cache = { at: Date.now(), data };
  return data;
}
