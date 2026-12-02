/**
 * Yahoo Finance (free, no key) — server-side fetch with in-memory caching.
 * v8 chart only: daily OHLCV bars + meta (price, previous close, volume,
 * 52-week high/low, long name). The v7 quote endpoint now returns 401
 * without an authenticated session, so trailing P/E, dividend yield and
 * market cap are NOT available from this free feed — the engine treats
 * them as null and the UI labels the value score a price-based proxy.
 * Yahoo is a free public source with no redistribution right and no SLA:
 * it can 429 or change shape. fetchChart retries transient failures with
 * backoff. Every caller must handle nulls; the UI labels sample fallback
 * data as sample. No Zerodha/Kite dependency.
 */

export interface ChartData {
  symbol: string;
  bars: { date: string; open: number; high: number; low: number; close: number; volume: number }[];
  meta: {
    price: number;
    /** Yahoo chartPreviousClose = the close BEFORE the requested range
     * (~6 months back for a 6mo fetch). It is NOT the previous trading
     * day's close — never use it as the day-change base. */
    prevClose: number;
    currency: string;
    volume: number;
    fiftyTwoWeekHigh: number | null;
    fiftyTwoWeekLow: number | null;
    longName: string | null;
    /** Last quote time (regular market) from Yahoo meta, epoch seconds.
     * Drives the per-chip "as of" times on the pre-market card. */
    marketTime: number | null;
  };
}

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";

interface CacheEntry<T> { at: number; data: T }
const chartCache = new Map<string, CacheEntry<ChartData>>();
const CHART_TTL_MS = 15 * 60 * 1000;

async function fetchJson(url: string): Promise<unknown> {
  const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" }, next: { revalidate: 0 } });
  if (!res.ok) throw new Error(`Yahoo ${res.status}`);
  return res.json();
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

export async function fetchChart(symbol: string, range: "6mo" | "2y" | "5d" = "6mo"): Promise<ChartData | null> {
  const key = `${symbol}:${range}`;
  const hit = chartCache.get(key);
  if (hit && Date.now() - hit.at < CHART_TTL_MS) return hit.data;
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=${range}&interval=1d&includePrePost=false`;
  const delays = [0, 500, 1500, 3000];
  for (let attempt = 0; attempt < delays.length; attempt++) {
    if (delays[attempt]) await sleep(delays[attempt]);
    try {
      const json = (await fetchJson(url)) as { chart?: { result?: Record<string, unknown>[]; error?: unknown } };
      const result = json.chart?.result?.[0];
      if (!result) return null;
      const ts = (result.timestamp as number[] | undefined) ?? [];
      const quote = (result.indicators as { quote?: Record<string, unknown>[] })?.quote?.[0] ?? {};
      const closes = (quote.close as (number | null)[] | undefined) ?? [];
      const opens = (quote.open as (number | null)[] | undefined) ?? [];
      const highs = (quote.high as (number | null)[] | undefined) ?? [];
      const lows = (quote.low as (number | null)[] | undefined) ?? [];
      const vols = (quote.volume as (number | null)[] | undefined) ?? [];
      const meta = (result.meta as Record<string, unknown>) ?? {};
      const bars: ChartData["bars"] = [];
      for (let i = 0; i < ts.length; i++) {
        const c = closes[i];
        if (c == null) continue;
        bars.push({
          date: new Date(ts[i] * 1000).toISOString().slice(0, 10),
          open: opens[i] ?? c,
          high: highs[i] ?? c,
          low: lows[i] ?? c,
          close: c,
          volume: vols[i] ?? 0,
        });
      }
      const numOrNull = (k: string): number | null => (typeof meta[k] === "number" ? (meta[k] as number) : null);
      // Corporate-action adjustment: Yahoo returns split/bonus-ADJUSTED
      // bars but an UNADJUSTED regularMarketPrice. E.g. TECHM's 1:1 bonus
      // (ex Nov 30, 2026): the bars were already halved (last close
      // 906.95) while regularMarketPrice stayed 1813.90 — mixing the two
      // bases produced a +149% "day change". Rescale the bars onto the
      // live-price basis so price, previous close, SMAs, zones and the
      // 52-week bounds share one basis. Uniform scaling preserves every
      // percentage-based calculation (returns, RSI, ATR/price, zones).
      // Only rescale on a clear gap (>2%), so ordinary intraday lag
      // between the live price and the last bar never triggers it.
      const lastClose = bars[bars.length - 1]?.close ?? 0;
      const livePrice = typeof meta.regularMarketPrice === "number" ? (meta.regularMarketPrice as number) : 0;
      if (lastClose > 0 && livePrice > 0) {
        const factor = livePrice / lastClose;
        if (Math.abs(factor - 1) > 0.02) {
          for (const b of bars) {
            b.open *= factor;
            b.high *= factor;
            b.low *= factor;
            b.close *= factor;
          }
        }
      }
      const data: ChartData = {
        symbol,
        bars,
        meta: {
          price: (meta.regularMarketPrice as number) ?? bars[bars.length - 1]?.close ?? 0,
          prevClose: (meta.chartPreviousClose as number) ?? 0,
          currency: String(meta.currency ?? "INR"),
          volume: (meta.regularMarketVolume as number) ?? 0,
          fiftyTwoWeekHigh: numOrNull("fiftyTwoWeekHigh"),
          fiftyTwoWeekLow: numOrNull("fiftyTwoWeekLow"),
          longName: typeof meta.longName === "string" ? meta.longName : null,
          marketTime: typeof meta.regularMarketTime === "number" ? (meta.regularMarketTime as number) : null,
        },
      };
      chartCache.set(key, { at: Date.now(), data });
      return data;
    } catch {
      // Transient failure (429/5xx/network) — retry with backoff; give up after the last attempt.
      continue;
    }
  }
  return null;
}
