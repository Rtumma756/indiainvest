/**
 * IndiaInvest "Today's Market Summary" — a daily, rule-based summary computed from
 * the app's own signals and factors. No paid API, no LLM call: every
 * number below comes from the loaded universe, the index quotes and
 * today's signals.
 *
 * The summary is structured data (labels + numbers), never prose written by
 * a model. The UI renders it with translated labels, so it respects the
 * language toggle. If the day's live data did not load, hasData is false
 * and the UI says so instead of writing filler.
 *
 * Compliance: informational / educational only. Signals are screening
 * results, never recommendations. Nothing here says buy, sell or hold.
 */
import type { IndexQuote, Signal, Stock } from "./types";
import { sectorStats } from "./sectors";

export type RegimeKey = "regimeRiskOn" | "regimeRiskOff" | "regimeMixed";

/**
 * Breadth band — the plain-language reading of breadthPct, by fixed rules:
 * under 40% of the universe in an uptrend = narrow (few stocks rising);
 * 40–60% = mixed; over 60% = broad strength (most stocks rising).
 * The panel headline leads with this reading, not the regime label.
 */
export type BreadthBand = "narrow" | "mixed" | "broad";

export function breadthBand(pct: number): BreadthBand {
  if (pct < 40) return "narrow";
  if (pct <= 60) return "mixed";
  return "broad";
}

export interface WatchItem {
  kind: "vix" | "oversold" | "overbought" | "demandSetups";
  count?: number;
  names?: string[];
  vix?: number;
  level?: "calm" | "elevated" | "high";
}

export interface AnalystTake {
  hasData: boolean;
  asOfDate: string; // data date (YYYY-MM-DD) or ""
  regimeKey: RegimeKey;
  breadthPct: number; // % of universe in an uptrend
  breadthBand: BreadthBand; // plain reading of breadthPct by fixed rules
  avgScore: number;
  leaders: { sector: string; changePct: number }[];
  laggards: { sector: string; changePct: number }[];
  topSignals: { symbol: string; name: string; score: number }[];
  watch: WatchItem[]; // 0–2 items
  noSignals: boolean;
  minRR: number;
}

export function buildAnalystTake(
  stocks: Stock[],
  indices: IndexQuote[],
  signals: Signal[],
  regimeLabel: string,
  dataAsOf: string,
  sampleMode: boolean,
  minRR = 2.5,
): AnalystTake {
  const empty: AnalystTake = {
    hasData: false, asOfDate: dataAsOf, regimeKey: "regimeMixed", breadthPct: 0, breadthBand: breadthBand(0), avgScore: 0,
    leaders: [], laggards: [], topSignals: [], watch: [], noSignals: true, minRR,
  };
  if (!stocks.length || stocks.length < 20 || sampleMode) return empty;

  const up = stocks.filter((s) => s.trend === "up").length;
  const breadthPct = Math.round((up / stocks.length) * 100);
  const avgScore = Math.round(stocks.reduce((a, s) => a + s.score, 0) / stocks.length);
  const regimeKey: RegimeKey = regimeLabel.startsWith("Risk-on")
    ? "regimeRiskOn"
    : regimeLabel.startsWith("Risk-off")
      ? "regimeRiskOff"
      : "regimeMixed";

  const sectors = sectorStats(stocks);
  const leaders = sectors.slice(0, 2).map((s) => ({ sector: s.sector, changePct: s.avgChange }));
  const laggards = sectors.slice(-2).reverse().map((s) => ({ sector: s.sector, changePct: s.avgChange }));

  const topSignals = signals.slice(0, 3).map((s) => ({ symbol: s.symbol, name: s.name, score: s.score }));

  const watch: WatchItem[] = [];
  const vixIx = indices.find((i) => i.symbol === "^INDIAVIX");
  if (vixIx && vixIx.price) {
    // Whole-number rounding, same as the index card (inr0) — "17", not "16.5".
    const v = Math.round(vixIx.price);
    watch.push({ kind: "vix", vix: v, level: v < 14 ? "calm" : v < 20 ? "elevated" : "high" });
  }
  const oversold = stocks.filter((s) => s.rsi < 30).sort((a, b) => a.rsi - b.rsi);
  const overbought = stocks.filter((s) => s.rsi > 70).sort((a, b) => b.rsi - a.rsi);
  const demandSetups = stocks.filter((s) => s.zone === "demand" && s.score >= 70).sort((a, b) => b.score - a.score);
  const candidates: WatchItem[] = [];
  if (oversold.length) candidates.push({ kind: "oversold", count: oversold.length, names: oversold.slice(0, 3).map((s) => s.symbol) });
  if (overbought.length) candidates.push({ kind: "overbought", count: overbought.length, names: overbought.slice(0, 3).map((s) => s.symbol) });
  if (demandSetups.length) candidates.push({ kind: "demandSetups", count: demandSetups.length, names: demandSetups.slice(0, 3).map((s) => s.symbol) });
  candidates.sort((a, b) => (b.count ?? 0) - (a.count ?? 0));
  watch.push(...candidates.slice(0, 2 - watch.length));

  return {
    hasData: true,
    asOfDate: dataAsOf,
    regimeKey,
    breadthPct,
    breadthBand: breadthBand(breadthPct),
    avgScore,
    leaders,
    laggards,
    topSignals,
    watch,
    noSignals: signals.length === 0,
    minRR,
  };
}
