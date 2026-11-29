/**
 * IndiaInvest sector & market-cap categorisation — pure functions only.
 *
 * Sectors come from the app's own universe mapping (lib/universe.ts).
 * Where Yahoo/the universe gives no sector, the stock is labelled
 * "Unclassified" — never guessed.
 *
 * Market-cap category is an index-membership proxy, the only honest one
 * the free feed supports: live market cap is unavailable (Yahoo's v7
 * quote endpoint 401s without auth), so no market-cap figure is invented.
 * NIFTY 50 + NIFTY Next 50 are the top 100 stocks by free-float market
 * cap, which is SEBI's large-cap definition. Midcap / Liquid is mid-cap.
 * The 200-stock universe holds no small-caps by construction (small-caps
 * sit beyond the top 250), so "Small" is a real category that is empty
 * here — shown as such, not hidden.
 */
import type { Stock } from "./types";

export type CapCategory = "Large" | "Mid" | "Small" | "Unclassified";

export function capCategory(stock: Stock): CapCategory {
  if (stock.group === "NIFTY 50" || stock.group === "NIFTY Next 50") return "Large";
  if (stock.group === "Midcap / Liquid") return "Mid";
  return "Unclassified";
}

/** Sector label for display: missing/placeholder sectors become "Unclassified". */
export function displaySector(stock: Stock): string {
  const s = (stock.sector || "").trim();
  if (!s || s === "—" || s === "-") return "Unclassified";
  return s;
}

export interface SectorStats {
  sector: string;
  count: number;
  /** Equal-weighted average day change of the sector's stocks, %. */
  avgChange: number;
  advancers: number;
  decliners: number;
  unchanged: number;
  /** Average composite score (same factor engine as the rankings). */
  avgScore: number;
  avgValue: number;
  avgQuality: number;
  avgMomentum: number;
  avgSdSetup: number;
  /** Top 3 by composite score. */
  top: Stock[];
  /** Top 2 by day change. */
  leaders: Stock[];
  /** Bottom 2 by day change. */
  laggards: Stock[];
}

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

/** One SectorStats per sector present in the loaded stocks, sorted by day change (best first). */
export function sectorStats(stocks: Stock[]): SectorStats[] {
  const bySector = new Map<string, Stock[]>();
  for (const s of stocks) {
    const key = displaySector(s);
    const arr = bySector.get(key) ?? [];
    arr.push(s);
    bySector.set(key, arr);
  }
  const out: SectorStats[] = [];
  for (const [sector, list] of bySector) {
    const sortedByScore = [...list].sort((a, b) => b.score - a.score);
    const sortedByChange = [...list].sort((a, b) => b.changePct - a.changePct);
    out.push({
      sector,
      count: list.length,
      avgChange: Math.round(avg(list.map((s) => s.changePct)) * 100) / 100,
      advancers: list.filter((s) => s.changePct > 0).length,
      decliners: list.filter((s) => s.changePct < 0).length,
      unchanged: list.filter((s) => s.changePct === 0).length,
      avgScore: Math.round(avg(list.map((s) => s.score))),
      avgValue: Math.round(avg(list.map((s) => s.value))),
      avgQuality: Math.round(avg(list.map((s) => s.quality))),
      avgMomentum: Math.round(avg(list.map((s) => s.momentum))),
      avgSdSetup: Math.round(avg(list.map((s) => s.sdSetup))),
      top: sortedByScore.slice(0, 3),
      leaders: sortedByChange.slice(0, 2),
      // Laggards are the bottom 2 of the stocks NOT already in leaders.
      // In a 3-stock sector the old top-2/bottom-2 lists overlapped and
      // the middle stock appeared in both — a stock is in one list only.
      // A single-stock sector has no laggard; the UI shows "only stock".
      laggards: (() => {
        const leaderSyms = new Set(sortedByChange.slice(0, 2).map((s) => s.symbol));
        return sortedByChange.filter((s) => !leaderSyms.has(s.symbol)).slice(-2).reverse();
      })(),
    });
  }
  return out.sort((a, b) => b.avgChange - a.avgChange);
}
