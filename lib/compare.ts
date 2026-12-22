/**
 * IndiaInvest head-to-head comparison — pure functions only.
 *
 * Compares 2–4 stocks on the same five factor groups and produces a
 * composite comparison score with its full weight breakdown, plus a
 * confluence check. The "suggested" pick is the highest composite score
 * among stocks that meet EVERY confluence check — a screening result,
 * never a recommendation. If no stock meets every check, there is no
 * highest-scoring match.
 *
 * Data honesty: this module only uses what the free feed actually
 * provides (daily OHLCV bars + chart meta + the four index quotes).
 * Fundamentals (P/E, P/B, ROE/ROCE, growth, margins, debt, free cash
 * flow, promoter holding, dividend yield, market cap) come from
 * Screener.in via /api/fundamentals, fetched on demand for the stocks
 * actually being compared — never the whole universe. News tone is a
 * rule-based read of Google News headlines. Anything no verified source
 * provides (EV/EBITDA, FII/DII flows, analyst ratings, put-call ratio)
 * is returned as null and the UI labels it "Not available" — never
 * fabricated, never guessed. Value and quality group scores are
 * price-based proxies built from the bars; the UI labels them as proxies.
 */
import type { Bar, IndexQuote, Stock } from "./types";
import type { Fundamentals } from "./fundamentals";
import { computeSignalLevels, pctChange, type SignalLevelsInvalidReason } from "./engine";

/** Comparison composite weights. Quality and value are heavier than sentiment — sentiment is not scored at all (no free source provides it). */
export const COMPARE_WEIGHTS = { value: 0.3, quality: 0.25, momentum: 0.25, sdSetup: 0.2, sentiment: 0 };

export type FactorGroup = "value" | "quality" | "technical" | "market" | "sentiment";

export interface FactorDef {
  id: string;
  group: FactorGroup;
  labelKey: string;
  explKey: string;
  /** Which direction is "better" for the highlight. null = no highlight (ambiguous). */
  better: "high" | "low" | null;
}

export const FACTOR_DEFS: FactorDef[] = [
  // ---- Value ----
  { id: "pe", group: "value", labelKey: "cmpPe", explKey: "cmpPeExp", better: "low" },
  { id: "peg", group: "value", labelKey: "cmpPeg", explKey: "cmpPegExp", better: "low" },
  { id: "pb", group: "value", labelKey: "cmpPb", explKey: "cmpPbExp", better: "low" },
  { id: "evebitda", group: "value", labelKey: "cmpEvEbitda", explKey: "cmpEvEbitdaExp", better: "low" },
  { id: "divYield", group: "value", labelKey: "cmpDivYield", explKey: "cmpDivYieldExp", better: "high" },
  { id: "marketCap", group: "value", labelKey: "cmpMarketCap", explKey: "cmpMarketCapExp", better: null },
  { id: "valueScore", group: "value", labelKey: "cmpValueScore", explKey: "cmpValueScoreExp", better: "high" },
  // ---- Growth & quality ----
  { id: "revGrowth", group: "quality", labelKey: "cmpRevGrowth", explKey: "cmpRevGrowthExp", better: "high" },
  { id: "epsGrowth", group: "quality", labelKey: "cmpEpsGrowth", explKey: "cmpEpsGrowthExp", better: "high" },
  { id: "roe", group: "quality", labelKey: "cmpRoe", explKey: "cmpRoeExp", better: "high" },
  { id: "margins", group: "quality", labelKey: "cmpMargins", explKey: "cmpMarginsExp", better: "high" },
  { id: "debt", group: "quality", labelKey: "cmpDebt", explKey: "cmpDebtExp", better: "low" },
  { id: "fcf", group: "quality", labelKey: "cmpFcf", explKey: "cmpFcfExp", better: "high" },
  { id: "promoter", group: "quality", labelKey: "cmpPromoter", explKey: "cmpPromoterExp", better: "high" },
  { id: "qualityScore", group: "quality", labelKey: "cmpQualityScore", explKey: "cmpQualityScoreExp", better: "high" },
  { id: "priceReturn6m", group: "quality", labelKey: "cmpPriceReturn6m", explKey: "cmpPriceReturn6mExp", better: "high" },
  // ---- Technicals ----
  { id: "priceVsSma50", group: "technical", labelKey: "cmpPriceVsSma50", explKey: "cmpPriceVsSma50Exp", better: "high" },
  { id: "priceVsSma200", group: "technical", labelKey: "cmpPriceVsSma200", explKey: "cmpPriceVsSma200Exp", better: "high" },
  { id: "rsi", group: "technical", labelKey: "cmpRsi", explKey: "cmpRsiExp", better: null },
  { id: "macd", group: "technical", labelKey: "cmpMacd", explKey: "cmpMacdExp", better: "high" },
  { id: "zone", group: "technical", labelKey: "cmpZone", explKey: "cmpZoneExp", better: null },
  { id: "relVolume", group: "technical", labelKey: "cmpRelVolume", explKey: "cmpRelVolumeExp", better: null },
  { id: "rangePos", group: "technical", labelKey: "cmpRangePos", explKey: "cmpRangePosExp", better: "low" },
  { id: "volatility", group: "technical", labelKey: "cmpVolatility", explKey: "cmpVolatilityExp", better: "low" },
  // ---- Market parameters ----
  { id: "niftyRegime", group: "market", labelKey: "cmpNiftyRegime", explKey: "cmpNiftyRegimeExp", better: null },
  { id: "sectorStrength", group: "market", labelKey: "cmpSectorStrength", explKey: "cmpSectorStrengthExp", better: "high" },
  { id: "vix", group: "market", labelKey: "cmpVix", explKey: "cmpVixExp", better: null },
  { id: "fii", group: "market", labelKey: "cmpFii", explKey: "cmpFiiExp", better: null },
  // ---- Sentiment ----
  { id: "newsTone", group: "sentiment", labelKey: "cmpNewsTone", explKey: "cmpNewsToneExp", better: null },
  { id: "analyst", group: "sentiment", labelKey: "cmpAnalyst", explKey: "cmpAnalystExp", better: null },
  { id: "pcr", group: "sentiment", labelKey: "cmpPcr", explKey: "cmpPcrExp", better: null },
];

export const FACTOR_GROUPS: { id: FactorGroup; labelKey: string }[] = [
  { id: "value", labelKey: "cmpGroupValue" },
  { id: "quality", labelKey: "cmpGroupQuality" },
  { id: "technical", labelKey: "cmpGroupTechnical" },
  { id: "market", labelKey: "cmpGroupMarket" },
  { id: "sentiment", labelKey: "cmpGroupSentiment" },
];

export interface FactorCell {
  /** Display text, e.g. "₹1,234.50", "+8.4%", "—". */
  display: string;
  /** Numeric value for best-cell highlighting; null when unavailable or not numeric. */
  numeric: number | null;
  available: boolean;
  /** True while the fundamentals fetch for this stock is still in
   *  flight — the UI shows a loading spinner, never "Not available". */
  loading?: boolean;
  /** Where the value came from, e.g. "Screener.in" — shown under the value. */
  source?: string;
}

export interface ConfluenceCheck {
  id: "cheap" | "growing" | "uptrend" | "sector" | "demand" | "notOverbought";
  met: boolean;
}

export interface CompareStats {
  stock: Stock;
  bars: number;
  dataAsOf: string;
  sample: boolean;
  /** Fundamentals from Screener.in / Google News, or null when no source returned them. */
  fundamentals: Fundamentals | null;
  /** Fundamentals fetch state: "loading" until the fetch resolves,
   *  "ready" when data arrived, "unavailable" when it genuinely failed.
   *  The table shows a loading spinner while "loading" — "Not available"
   *  appears only for "unavailable", never for a fetch still in flight. */
  fundStatus: "loading" | "ready" | "unavailable";
  macd: number | null;
  macdSignal: number | null;
  ret1m: number | null;
  ret3m: number | null;
  ret6m: number | null;
  relVolume: number | null;
  rangePos: number | null; // 0–100, price position in its 52-week high/low
  volPct: number; // ATR / price * 100
  niftyChange: number | null;
  niftyRegime: string;
  sectorIndexName: string;
  sectorChange: number | null;
  sectorVsNifty: number | null;
  vix: number | null;
  vixChange: number | null;
  composite: number;
  breakdown: { key: "value" | "quality" | "momentum" | "sdSetup"; weight: number; score: number; contribution: number }[];
  confluence: ConfluenceCheck[];
  allConfluence: boolean;
  entry: number;
  stop: number;
  /** Near edge of the supply zone — an actual level, never derived from the minimum R:R. */
  target: number;
  /** (target − entry) / (entry − stop) from the actual levels; 0 when they are not ordered stop < entry < target. */
  rr: number;
  /**
   * True only when stop < entry < target on actual levels and the
   * actual R:R clears the minimum. A stock can still be compared
   * when false, but it is never the suggested pick — its levels are
   * not a usable setup (e.g. price already below the demand zone,
   * which put the stop above the entry, or supply at/below entry).
   */
  levelsValid: boolean;
  levelsInvalidReason: SignalLevelsInvalidReason | null;
}

function ema(values: number[], period: number): number[] {
  const k = 2 / (period + 1);
  const out: number[] = [];
  let prev = values[0] ?? 0;
  for (let i = 0; i < values.length; i++) {
    prev = i === 0 ? values[0] : values[i] * k + prev * (1 - k);
    out.push(prev);
  }
  return out;
}

/** MACD (12, 26, 9) from closes. null when fewer than 35 closes. */
export function macdValues(closes: number[]): { macd: number; signal: number; histogram: number } | null {
  if (closes.length < 35) return null;
  const e12 = ema(closes, 12);
  const e26 = ema(closes, 26);
  const line = e12.map((v, i) => v - e26[i]);
  const sig = ema(line, 9);
  const m = line[line.length - 1];
  const s = sig[sig.length - 1];
  return { macd: Math.round(m * 100) / 100, signal: Math.round(s * 100) / 100, histogram: Math.round((m - s) * 100) / 100 };
}

/** Sector index quote for a stock: Banks → NIFTY Bank, IT → NIFTY IT, everything else → NIFTY 50. */
export function sectorIndexFor(stock: Stock, indices: IndexQuote[]): { name: string; changePct: number | null } {
  const want = stock.sector === "Banks" ? "^NSEBANK" : stock.sector === "IT" ? "^CNXIT" : "^NSEI";
  const ix = indices.find((i) => i.symbol === want);
  if (!ix || !ix.price) return { name: want === "^NSEI" ? "NIFTY 50" : want === "^NSEBANK" ? "NIFTY Bank" : "NIFTY IT", changePct: null };
  return { name: ix.name, changePct: ix.changePct };
}

export function buildCompareStats(stock: Stock, bars: Bar[], indices: IndexQuote[], regimeLabel: string, minRR = 2.5, fund: Fundamentals | null = null): CompareStats {
  const closes = bars.map((b) => b.close);
  const macd = closes.length >= 35 ? macdValues(closes) : null;
  const price = stock.price;
  const window = bars.slice(-252);
  const hi52 = window.length ? Math.max(...window.map((b) => b.high)) : 0;
  const lo52 = window.length ? Math.min(...window.map((b) => b.low)) : 0;
  const rangePos = hi52 > lo52 ? Math.round(((price - lo52) / (hi52 - lo52)) * 1000) / 10 : null;
  const vols = bars.map((b) => b.volume);
  const avgVol20 = vols.length > 20 ? vols.slice(-21, -1).reduce((a, b) => a + b, 0) / 20 : null;
  const relVolume = avgVol20 && avgVol20 > 0 ? Math.round((stock.volume / avgVol20) * 100) / 100 : null;
  const nifty = indices.find((i) => i.symbol === "^NSEI");
  const niftyChange = nifty && nifty.price ? nifty.changePct : null;
  const sector = sectorIndexFor(stock, indices);
  const vixIx = indices.find((i) => i.symbol === "^INDIAVIX");

  const composite = Math.round(
    COMPARE_WEIGHTS.value * stock.value +
    COMPARE_WEIGHTS.quality * stock.quality +
    COMPARE_WEIGHTS.momentum * stock.momentum +
    COMPARE_WEIGHTS.sdSetup * stock.sdSetup,
  );
  const breakdown: CompareStats["breakdown"] = [
    { key: "value", weight: COMPARE_WEIGHTS.value, score: stock.value, contribution: Math.round(COMPARE_WEIGHTS.value * stock.value * 10) / 10 },
    { key: "quality", weight: COMPARE_WEIGHTS.quality, score: stock.quality, contribution: Math.round(COMPARE_WEIGHTS.quality * stock.quality * 10) / 10 },
    { key: "momentum", weight: COMPARE_WEIGHTS.momentum, score: stock.momentum, contribution: Math.round(COMPARE_WEIGHTS.momentum * stock.momentum * 10) / 10 },
    { key: "sdSetup", weight: COMPARE_WEIGHTS.sdSetup, score: stock.sdSetup, contribution: Math.round(COMPARE_WEIGHTS.sdSetup * stock.sdSetup * 10) / 10 },
  ];
  const confluence: ConfluenceCheck[] = [
    { id: "cheap", met: stock.value >= 50 },
    { id: "growing", met: stock.quality >= 50 },
    { id: "uptrend", met: stock.trend === "up" },
    { id: "sector", met: sector.changePct != null ? sector.changePct >= 0 : true },
    { id: "demand", met: stock.zone !== "supply" },
    { id: "notOverbought", met: stock.rsi < 70 },
  ];
  const levels = computeSignalLevels(stock, minRR);
  return {
    stock,
    bars: bars.length,
    dataAsOf: stock.dataAsOf || bars[bars.length - 1]?.date || "",
    sample: stock.sample,
    fundamentals: fund,
    fundStatus: fund ? "ready" : "loading",
    macd: macd?.macd ?? null,
    macdSignal: macd?.signal ?? null,
    ret1m: closes.length > 21 ? Math.round(pctChange(closes, 21) * 10) / 10 : null,
    ret3m: closes.length > 63 ? Math.round(pctChange(closes, 63) * 10) / 10 : null,
    ret6m: closes.length > 126 ? Math.round(pctChange(closes, 126) * 10) / 10 : null,
    relVolume,
    rangePos,
    volPct: price ? Math.round((stock.atr / price) * 1000) / 10 : 0,
    niftyChange,
    niftyRegime: regimeLabel,
    sectorIndexName: sector.name,
    sectorChange: sector.changePct,
    sectorVsNifty: sector.changePct != null && niftyChange != null ? Math.round((sector.changePct - niftyChange) * 100) / 100 : null,
    vix: vixIx && vixIx.price ? vixIx.price : null,
    vixChange: vixIx && vixIx.price ? vixIx.changePct : null,
    composite,
    breakdown,
    confluence,
    allConfluence: confluence.every((c) => c.met),
    entry: levels.entry,
    stop: levels.stop,
    target: levels.target,
    rr: levels.rr,
    levelsValid: levels.valid,
    levelsInvalidReason: levels.invalidReason,
  };
}

/** One factor cell for one stock. Unavailable factors return available:false — the UI shows "Not available", never a guess. */
export function factorCell(def: FactorDef, cs: CompareStats): FactorCell {
  const na: FactorCell = { display: "—", numeric: null, available: false };
  const s = cs.stock;
  const pc = (n: number) => `${n >= 0 ? "+" : ""}${n.toFixed(1)}%`;
  const f = cs.fundamentals;
  const src = "Screener.in";
  const num1 = (n: number) => `${n.toFixed(1)}`;
  // Fundamentals-backed factors: while the fetch is still in flight the
  // cell reports "loading" so the UI shows a spinner; "Not available"
  // is only for a fetch that genuinely failed (fundStatus "unavailable").
  const fundNA = (): FactorCell =>
    cs.fundStatus === "loading" ? { display: "", numeric: null, available: false, loading: true } : na;
  switch (def.id) {
    case "pe": return f?.pe != null ? { display: num1(f.pe), numeric: f.pe, available: true, source: src } : fundNA();
    case "peg": {
      // Calculated, not quoted: P/E ÷ net-profit growth. Only when growth is positive.
      if (f?.pe == null || f?.epsGrowth == null || f.epsGrowth <= 0) return fundNA();
      const peg = Math.round((f.pe / f.epsGrowth) * 10) / 10;
      return { display: num1(peg), numeric: peg, available: true, source: `${src} · calculated` };
    }
    case "pb": return f?.pb != null ? { display: f.pb.toFixed(2), numeric: f.pb, available: true, source: src } : fundNA();
    case "divYield": return f?.divYield != null ? { display: `${num1(f.divYield)}%`, numeric: f.divYield, available: true, source: src } : fundNA();
    case "marketCap": return f?.marketCapCr != null ? { display: `₹${Math.round(f.marketCapCr).toLocaleString("en-IN")} Cr`, numeric: f.marketCapCr, available: true, source: src } : fundNA();
    case "revGrowth": return f?.salesGrowth != null ? { display: pc(f.salesGrowth), numeric: f.salesGrowth, available: true, source: src } : fundNA();
    case "epsGrowth": return f?.epsGrowth != null ? { display: pc(f.epsGrowth), numeric: f.epsGrowth, available: true, source: src } : fundNA();
    case "roe": return f?.roe != null ? { display: `${num1(f.roe)}%`, numeric: f.roe, available: true, source: src } : fundNA();
    case "margins": return f?.opm != null ? { display: `OPM ${num1(f.opm)}%`, numeric: f.opm, available: true, source: src } : fundNA();
    case "debt": return f?.debtToEquity != null ? { display: `${f.debtToEquity.toFixed(2)}×`, numeric: f.debtToEquity, available: true, source: src } : fundNA();
    case "fcf": return f?.fcfCr != null ? { display: `₹${Math.round(f.fcfCr).toLocaleString("en-IN")} Cr`, numeric: f.fcfCr, available: true, source: src } : fundNA();
    case "promoter": return f?.promoter != null ? { display: `${num1(f.promoter)}%`, numeric: f.promoter, available: true, source: src } : fundNA();
    case "newsTone": return f?.newsTone != null ? { display: `${f.newsToneLabel ?? "Mixed"} (${f.newsTone >= 0 ? "+" : ""}${f.newsTone})`, numeric: f.newsTone, available: true, source: "Google News · rule-based" } : fundNA();
    case "evebitda":
    case "fii": case "analyst": case "pcr":
      return na;
    case "valueScore": return { display: `${s.value}/100`, numeric: s.value, available: true };
    case "qualityScore": return { display: `${s.quality}/100`, numeric: s.quality, available: true };
    case "priceReturn6m": return cs.ret6m == null ? na : { display: pc(cs.ret6m), numeric: cs.ret6m, available: true };
    case "priceVsSma50": return { display: pc(((s.price - s.sma50) / s.sma50) * 100), numeric: Math.round(((s.price - s.sma50) / s.sma50) * 1000) / 10, available: true };
    case "priceVsSma200": return { display: pc(((s.price - s.sma200) / s.sma200) * 100), numeric: Math.round(((s.price - s.sma200) / s.sma200) * 1000) / 10, available: true };
    case "rsi": return { display: String(s.rsi), numeric: s.rsi, available: true };
    case "macd": return cs.macd == null ? na : { display: `${cs.macd >= 0 ? "+" : ""}${cs.macd} (${cs.macd >= (cs.macdSignal ?? 0) ? "above" : "below"} signal)`, numeric: cs.macd, available: true };
    case "zone": return { display: s.zone === "demand" ? "Demand" : s.zone === "supply" ? "Supply" : "Mid", numeric: null, available: true };
    case "relVolume": return cs.relVolume == null ? na : { display: `${cs.relVolume}×`, numeric: cs.relVolume, available: true };
    case "rangePos": return cs.rangePos == null ? na : { display: `${cs.rangePos}%`, numeric: cs.rangePos, available: true };
    case "volatility": return { display: `${cs.volPct}%`, numeric: cs.volPct, available: true };
    case "niftyRegime": return { display: cs.niftyRegime, numeric: null, available: true };
    case "sectorStrength": return cs.sectorChange == null ? na : { display: `${cs.sectorIndexName} ${pc(cs.sectorChange)}`, numeric: cs.sectorChange, available: true };
    case "vix": return cs.vix == null ? na : { display: `${Math.round(cs.vix)} (${pc(cs.vixChange ?? 0)})`, numeric: cs.vix, available: true };
    default: return na;
  }
}

/** The highest-scoring match: highest composite among stocks meeting every confluence check AND with valid actual levels (stop < entry < target, actual R:R at/above the minimum). null when none qualifies — the UI then shows no pick, only the scores. */
export function suggestPick(stats: CompareStats[]): CompareStats | null {
  const eligible = stats.filter((cs) => cs.allConfluence && cs.levelsValid);
  if (!eligible.length) return null;
  return eligible.reduce((best, cs) => (cs.composite > best.composite ? cs : best), eligible[0]);
}
