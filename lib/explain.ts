/**
 * IndiaInvest stock explanations + data-quality gates (Phase 1 trust pass).
 *
 * Everything here is derived from data the app already fetches (Yahoo
 * prices/bars, the factor scores in lib/engine.ts, flags) — never invented.
 * Where a figure is unavailable from the free feed, the explanation says
 * so instead of guessing. All text is rendered through i18n keys with
 * {param} placeholders replaced by the UI, so EN/TE/GU stay in sync.
 *
 * Verified against lib/engine.ts scoreStock:
 *  - score = momentum*0.3 + value*0.2 + quality*0.2 + sdSetup*0.3
 *  - value is a price-vs-52-week-range proxy; the P/E leg is fixed at
 *    50/100 because the free chart feed carries no P/E (trailingPE is
 *    always null in app/page.tsx).
 *  - SMA200 is only a real 200-day average with >= 200 closes; below
 *    that the trend test uses SMA50 (see engine.ts hasSma200).
 *  - a stock is scored only with >= 30 bars.
 */
import type { Stock } from "./types";
import { UNIVERSE } from "./universe";
import { translate, type Lang } from "./i18n";

export interface ExplLine {
  key: string;
  params?: Record<string, string | number>;
}

export interface StockExplanation {
  why: ExplLine;
  attractive: ExplLine[];
  warnings: ExplLine[];
  valuation: ExplLine;
  monitor: ExplLine[];
  invalidates: ExplLine[];
  dataGaps: ExplLine[];
}

function line(key: string, params?: Record<string, string | number>): ExplLine {
  return params ? { key, params } : { key };
}

/** Render one explanation line in the given language ({param} replaced). */
export function renderExplLine(lang: Lang, l: ExplLine): string {
  let s = translate(lang, l.key);
  if (l.params) {
    for (const [k, v] of Object.entries(l.params)) {
      s = s.split(`{${k}}`).join(String(v));
    }
  }
  return s;
}

/** Render a whole explanation as plain sentences (English default) — the
 *  grounding Genie (Live) reads when it explains a stock aloud. */
export function renderExplanationText(e: StockExplanation, lang: Lang = "en"): string {
  const parts = [
    renderExplLine(lang, e.why),
    ...e.attractive.slice(0, 2).map((l) => renderExplLine(lang, l)),
    ...e.warnings.slice(0, 2).map((l) => renderExplLine(lang, l)),
    renderExplLine(lang, e.valuation),
    ...e.dataGaps.map((l) => renderExplLine(lang, l)),
  ];
  return parts.join(" ");
}

/**
 * Zone proximity — the "near" rule, defined once.
 *
 * The engine's zone field is coarse: zone === "supply" whenever the price
 * is at or above the supply-zone low, and zone === "demand" whenever the
 * price is at or below the demand-zone high. Calling either of those
 * "near"/"in" the zone is wrong when the price sits far outside it
 * (e.g. RELIANCE at ₹1,349 was called "near its supply zone
 * ₹1,184–₹1,204" — 12% above it). So the wording is decided by the
 * actual distance, not by the zone label:
 *  - inside the zone -> "in"
 *  - within NEAR_ZONE_PCT of the zone edge -> "just above/below ... by X%"
 *  - further away -> "X% above/below ..." (never "near")
 */
export const NEAR_ZONE_PCT = 3;

export type ZonePosition =
  | { side: "in" }
  | { side: "justAbove" | "above"; pct: number }
  | { side: "justBelow" | "below"; pct: number };

export function zonePosition(price: number, low: number, high: number): ZonePosition {
  if (price >= low && price <= high) return { side: "in" };
  if (price > high) {
    const pct = ((price - high) / high) * 100;
    return pct <= NEAR_ZONE_PCT ? { side: "justAbove", pct } : { side: "above", pct };
  }
  const pct = ((low - price) / low) * 100;
  return pct <= NEAR_ZONE_PCT ? { side: "justBelow", pct } : { side: "below", pct };
}

function pct1(pct: number): number {
  return Math.round(pct * 10) / 10;
}

/** Plain-English explanation for one scored stock. Never invents figures. */
export function explainStock(s: Stock): StockExplanation {
  const supplyPos = zonePosition(s.price, s.supplyLow, s.supplyHigh);
  const demandPos = zonePosition(s.price, s.demandLow, s.demandHigh);
  const supplyParams = { name: s.name, low: s.supplyLow, high: s.supplyHigh, score: s.score, pct: pct1(supplyPos.side === "in" ? 0 : supplyPos.pct) };
  const demandParams = { name: s.name, low: s.demandLow, high: s.demandHigh, score: s.score, pct: pct1(demandPos.side === "in" ? 0 : demandPos.pct) };
  const why: ExplLine =
    s.trend === "down"
      ? line("exWhyDown", { name: s.name, score: s.score })
      : s.zone === "demand"
        ? demandPos.side === "in"
          ? line("exWhyDemand", demandParams)
          : demandPos.side === "justBelow"
            ? line("exWhyDemandJustBelow", demandParams)
            : line("exWhyDemandBelow", demandParams)
        : s.zone === "supply"
          ? supplyPos.side === "in"
            ? line("exWhySupply", supplyParams)
            : supplyPos.side === "justAbove"
              ? line("exWhySupplyJustAbove", supplyParams)
              : line("exWhySupplyAbove", supplyParams)
          : line("exWhyMid", { name: s.name, score: s.score });

  const attractive: ExplLine[] = [];
  if (s.zone === "demand") {
    if (demandPos.side === "in") attractive.push(line("exAttrDemand", { low: s.demandLow, high: s.demandHigh }));
    else if (demandPos.side === "justBelow") attractive.push(line("exAttrDemandJustBelow", { low: s.demandLow, high: s.demandHigh, pct: pct1(demandPos.pct) }));
    else attractive.push(line("exAttrDemandBelow", { low: s.demandLow, high: s.demandHigh, pct: pct1(demandPos.pct) }));
  }
  if (s.trend === "up" && s.price > s.sma50) attractive.push(line("exAttrUptrend"));
  if (s.momentum >= 65) attractive.push(line("exAttrMomentum", { m: s.momentum }));
  if (s.value >= 70) attractive.push(line("exAttrValue", { v: s.value }));
  if (s.quality >= 65) attractive.push(line("exAttrQuality", { q: s.quality }));
  if (s.divYield >= 3) attractive.push(line("exAttrDividend", { y: s.divYield }));
  // "Oversold in a demand zone" only when the price is actually inside
  // the zone — a stock that has fallen through it is not "in" it.
  if (s.rsi < 35 && s.zone === "demand" && demandPos.side === "in") attractive.push(line("exAttrOversold", { rsi: s.rsi }));
  if (!attractive.length) attractive.push(line("exAttrNone"));

  const warnings: ExplLine[] = [];
  if (s.rsi > 70) warnings.push(line("exWarnOverbought", { rsi: s.rsi }));
  if (s.rsi < 30) warnings.push(line("exWarnRsiLow", { rsi: s.rsi }));
  if (s.trend === "down") warnings.push(line("exWarnDowntrend"));
  if (s.zone === "supply") {
    if (supplyPos.side === "in") warnings.push(line("exWarnSupply", { low: s.supplyLow, high: s.supplyHigh }));
    else if (supplyPos.side === "justAbove") warnings.push(line("exWarnSupplyJustAbove", { low: s.supplyLow, high: s.supplyHigh, pct: pct1(supplyPos.pct) }));
    else warnings.push(line("exWarnSupplyAbove", { low: s.supplyLow, high: s.supplyHigh, pct: pct1(supplyPos.pct) }));
  }
  if (s.atr / s.price > 0.04) warnings.push(line("exWarnHighVol", { v: Math.round((s.atr / s.price) * 1000) / 10 }));
  if (s.volume < 100000) warnings.push(line("exWarnLowLiq"));
  if (s.score < 45) warnings.push(line("exWarnLowScore", { score: s.score }));
  if (!warnings.length) warnings.push(line("exWarnNone"));

  const valuation: ExplLine =
    s.value >= 70
      ? line("exValCheap", { v: s.value })
      : s.value >= 40
        ? line("exValMid", { v: s.value })
        : line("exValHigh", { v: s.value });

  const monitor: ExplLine[] = [
    line("exMonStop", { low: s.demandLow }),
    line("exMonSma50", { v: s.sma50 }),
    line("exMonRsi", { rsi: s.rsi }),
    line("exMonSector", { sector: s.sector }),
  ];

  const invalidates: ExplLine[] = [
    line("exInvBelowZone", { low: s.demandLow }),
    line("exInvBelowSma50", { v: s.sma50 }),
    line("exInvTrendDown"),
  ];

  // Data gaps — honest about what the free feed does NOT provide.
  const dataGaps: ExplLine[] = [line("exGapFund")];
  if (s.bars > 0 && s.bars < 200) dataGaps.push(line("exGapSma200", { bars: s.bars }));
  if (s.marketCapCr === 0) dataGaps.push(line("exGapMcap"));
  if (s.sample) dataGaps.push(line("exGapSample"));

  return { why, attractive, warnings, valuation, monitor, invalidates, dataGaps };
}

// ---------- Data quality / signal trust ----------

export type SignalTrust = "trusted" | "partial" | "withheld";

/**
 * Hard rule (assessment §2D): never display a confident buy signal when
 * the underlying data is incomplete or stale — show a transparent
 * warning instead of the score.
 *
 *  - sample fallback (live feed failed) or fewer than half the universe
 *    loaded  -> withheld: no signal cards at all.
 *  - at least half but not the whole universe -> partial: signals shown
 *    with an amber warning that they rest on incomplete data.
 *  - full universe, live data -> trusted.
 */
export function signalsTrust(args: { sampleMode: boolean; loadedCount: number; total?: number }): SignalTrust {
  const total = args.total ?? UNIVERSE.length;
  if (args.sampleMode) return "withheld";
  if (args.loadedCount < Math.ceil(total / 2)) return "withheld";
  if (args.loadedCount < total) return "partial";
  return "trusted";
}

/** How many of the universe loaded, for the data-quality note. */
export function dataQuality(args: { loadedCount: number; total?: number; sampleMode: boolean }): {
  loaded: number;
  total: number;
  missing: string[];
  sampleMode: boolean;
} {
  const total = args.total ?? UNIVERSE.length;
  return { loaded: args.loadedCount, total, missing: [], sampleMode: args.sampleMode };
}

/** Universe counts, verified against lib/universe.ts ROWS. */
export function universeCounts(): { nifty50: number; next50: number; midcap: number; total: number } {
  const nifty50 = UNIVERSE.filter((u) => u.group === "NIFTY 50").length;
  const next50 = UNIVERSE.filter((u) => u.group === "NIFTY Next 50").length;
  const midcap = UNIVERSE.filter((u) => u.group === "Midcap / Liquid").length;
  return { nifty50, next50, midcap, total: UNIVERSE.length };
}
