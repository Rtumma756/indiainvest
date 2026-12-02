/**
 * IndiaInvest Company Health (Phase 2).
 *
 * A per-stock health view built ONLY from data the app already computes
 * or already fetches on demand — never invented:
 *  - price data the engine already scores (trend, momentum, value proxy,
 *    quality proxy, S&D zone, RSI, ATR, SMAs, dividend yield) — source
 *    labelled "price";
 *  - Screener.in fundamentals the Compare view already fetches on
 *    demand (P/E, P/B, ROE, ROCE, OPM, sales/profit growth, debt-to-
 *    equity, free cash flow, promoter holding) — source labelled
 *    "fundamentals";
 *  - anything neither source provides stays "unknown" and the UI says
 *    so plainly — never a guessed number.
 *
 * A health pillar is not a buy/sell call. It is a plain-language read
 * of one dimension of the company, with its evidence and its source.
 */
import type { Stock } from "./types";
import type { Fundamentals } from "./fundamentals";

export type HealthStatus = "strong" | "ok" | "watch" | "weak" | "unknown";

export type HealthSource = "price" | "fundamentals" | "unavailable";

export interface HealthPillar {
  id: string;
  /** i18n key for the pillar label. */
  labelKey: string;
  status: HealthStatus;
  /** Plain-language evidence line (already rendered, EN-first). */
  detail: string;
  source: HealthSource;
  /** The figure behind the line, or null when unavailable. */
  valueText: string;
}

export interface CompanyHealth {
  symbol: string;
  name: string;
  sector: string;
  /** 0–100 across the pillars that have data; null when nothing has data. */
  overallScore: number | null;
  overall: HealthStatus;
  pillars: HealthPillar[];
  strengths: string[];
  concerns: string[];
  /** Honest gaps: what the app cannot say about this company. */
  dataGaps: string[];
  priceAsOf: string;
  /** Screener.in fetch time, or null when fundamentals were not loaded. */
  fundAsOf: string | null;
  sample: boolean;
}

const STATUS_SCORE: Record<Exclude<HealthStatus, "unknown">, number> = {
  strong: 90,
  ok: 70,
  watch: 50,
  weak: 25,
};

function pillar(
  id: string,
  labelKey: string,
  status: HealthStatus,
  detail: string,
  source: HealthSource,
  valueText = "",
): HealthPillar {
  return { id, labelKey, status, detail, source, valueText };
}

function fmtPct(v: number | null, digits = 1): string {
  return v == null ? "—" : `${v.toFixed(digits)}%`;
}

/**
 * Health for one scored stock. `fund` is the Screener.in result for
 * this stock (null when it has not been fetched or the fetch failed).
 * Every pillar says where its evidence comes from.
 */
export function computeCompanyHealth(stock: Stock, fund: Fundamentals | null): CompanyHealth {
  const pillars: HealthPillar[] = [];
  const strengths: string[] = [];
  const concerns: string[] = [];
  const dataGaps: string[] = [];

  // 1. Trend & momentum — from the price data the engine already scores.
  const volPct = stock.price > 0 ? (stock.atr / stock.price) * 100 : 0;
  if (stock.trend === "up" && stock.momentum >= 60) {
    pillars.push(pillar("trend", "healthTrend", "strong",
      `Uptrend: price above its 50-day average (₹${stock.sma50.toLocaleString("en-IN")}) with momentum ${stock.momentum}/100.`,
      "price", `${stock.momentum}/100`));
    strengths.push("Price trend is up, with momentum behind it.");
  } else if (stock.trend === "down") {
    pillars.push(pillar("trend", "healthTrend", "weak",
      `Downtrend: price below its 50-day average (₹${stock.sma50.toLocaleString("en-IN")}) and the average turning down.`,
      "price", `${stock.momentum}/100`));
    concerns.push("The price is in a downtrend — the short-term direction is against it.");
  } else if (stock.momentum >= 55) {
    pillars.push(pillar("trend", "healthTrend", "ok",
      `Flat-to-up trend: momentum ${stock.momentum}/100, price near its 50-day average (₹${stock.sma50.toLocaleString("en-IN")}).`,
      "price", `${stock.momentum}/100`));
  } else {
    pillars.push(pillar("trend", "healthTrend", "watch",
      `Weak momentum ${stock.momentum}/100 and a flat trend — no clear direction from price.`,
      "price", `${stock.momentum}/100`));
    concerns.push("Momentum is weak — the price shows no clear direction.");
  }

  // 2. Valuation — the value score is a price-vs-52-week-range proxy;
  // the P/E leg is real only when Screener.in supplied it.
  if (fund?.pe != null) {
    const peLabel = fund.pe <= 15 ? "low" : fund.pe <= 25 ? "moderate" : fund.pe <= 40 ? "high" : "very high";
    const status: HealthStatus = fund.pe <= 15 ? "strong" : fund.pe <= 25 ? "ok" : fund.pe <= 40 ? "watch" : "weak";
    pillars.push(pillar("valuation", "healthValuation", status,
      `P/E ${fund.pe} (${peLabel} vs earnings, Screener.in) and value score ${stock.value}/100 on the 52-week price range.`,
      "fundamentals", `P/E ${fund.pe}`));
    if (status === "weak") concerns.push(`P/E ${fund.pe} is high — the price needs strong earnings to justify it.`);
    if (status === "strong") strengths.push(`P/E ${fund.pe} is low vs earnings — cheap on this measure.`);
  } else {
    const status: HealthStatus = stock.value >= 70 ? "ok" : stock.value >= 40 ? "watch" : "weak";
    pillars.push(pillar("valuation", "healthValuation", status,
      `Value score ${stock.value}/100 from where the price sits in its 52-week range only — no P/E in the free feed, so this says nothing about earnings.`,
      "price", `${stock.value}/100`));
    dataGaps.push("P/E is not loaded for this stock — valuation here is a price-range proxy only.");
    if (stock.value < 40) concerns.push("Near the top of its 52-week range — pricey on the range proxy.");
  }

  // 3. Profitability — ROE / ROCE / operating margin, fundamentals only.
  if (fund && (fund.roe != null || fund.roce != null || fund.opm != null)) {
    const roe = fund.roe;
    const status: HealthStatus = roe != null && roe >= 15 ? "strong" : roe != null && roe >= 10 ? "ok" : roe != null && roe >= 5 ? "watch" : "weak";
    pillars.push(pillar("profitability", "healthProfitability", status,
      `ROE ${fmtPct(roe)}, ROCE ${fmtPct(fund.roce)}, operating margin ${fmtPct(fund.opm)} (Screener.in, latest year).`,
      "fundamentals", `ROE ${fmtPct(roe)}`));
    if (status === "strong") strengths.push(`Profitability is strong — ROE ${fmtPct(roe)}.`);
    if (status === "weak") concerns.push(`Profitability looks weak — ROE ${fmtPct(roe)}.`);
  } else {
    pillars.push(pillar("profitability", "healthProfitability", "unknown",
      "Profitability (ROE, ROCE, margins) is not available — Screener.in data has not been loaded for this stock.",
      "unavailable"));
    dataGaps.push("ROE, ROCE and margins are unavailable until fundamentals load.");
  }

  // 4. Debt — borrowings / net worth from Screener.in.
  if (fund?.debtToEquity != null) {
    const d = fund.debtToEquity;
    const status: HealthStatus = d <= 0.3 ? "strong" : d <= 0.7 ? "ok" : d <= 1.5 ? "watch" : "weak";
    pillars.push(pillar("debt", "healthDebt", status,
      `Debt-to-equity ${d} (borrowings vs net worth, Screener.in). ${d <= 0.3 ? "Very low debt." : d <= 0.7 ? "Moderate debt." : d <= 1.5 ? "Debt is material — watch it against earnings." : "High debt for its net worth."}`,
      "fundamentals", `${d}x`));
    if (status === "strong") strengths.push("Very low debt vs net worth.");
    if (status === "weak" || status === "watch") concerns.push(`Debt-to-equity ${d} — debt is ${status === "weak" ? "high" : "material"} vs net worth.`);
  } else {
    pillars.push(pillar("debt", "healthDebt", "unknown",
      "Debt is not available — Screener.in data has not been loaded for this stock.",
      "unavailable"));
    dataGaps.push("Debt-to-equity is unavailable until fundamentals load.");
  }

  // 5. Cash flow — free cash flow, fundamentals only.
  if (fund?.fcfCr != null) {
    const status: HealthStatus = fund.fcfCr > 0 ? "ok" : "weak";
    pillars.push(pillar("cashflow", "healthCashflow", status,
      fund.fcfCr > 0
        ? `Free cash flow ₹${fund.fcfCr.toLocaleString("en-IN")} crore (latest year, Screener.in) — the business generates cash after spending.`
        : `Free cash flow ₹${fund.fcfCr.toLocaleString("en-IN")} crore (latest year, Screener.in) — cash flow is negative.`,
      "fundamentals", `₹${fund.fcfCr.toLocaleString("en-IN")} cr`));
    if (fund.fcfCr <= 0) concerns.push("Free cash flow is negative — the business is spending more cash than it makes.");
  } else {
    pillars.push(pillar("cashflow", "healthCashflow", "unknown",
      "Free cash flow is not available — Screener.in data has not been loaded for this stock.",
      "unavailable"));
    dataGaps.push("Free cash flow is unavailable until fundamentals load.");
  }

  // 6. Growth — sales and net-profit growth, fundamentals only.
  if (fund && (fund.salesGrowth != null || fund.epsGrowth != null)) {
    const g = fund.salesGrowth;
    const status: HealthStatus = g != null && g >= 15 ? "strong" : g != null && g >= 5 ? "ok" : g != null && g >= 0 ? "watch" : "weak";
    pillars.push(pillar("growth", "healthGrowth", status,
      `Sales growth ${fmtPct(g)} year-on-year; net-profit growth ${fmtPct(fund.epsGrowth)} (Screener.in, latest yearly results).`,
      "fundamentals", `${fmtPct(g)} sales`));
    if (status === "weak") concerns.push(`Sales are shrinking (${fmtPct(g)} year-on-year).`);
    if (status === "strong") strengths.push(`Sales growing fast (${fmtPct(g)} year-on-year).`);
  } else {
    pillars.push(pillar("growth", "healthGrowth", "unknown",
      "Growth (sales, profit) is not available — Screener.in data has not been loaded for this stock.",
      "unavailable"));
    dataGaps.push("Sales and profit growth are unavailable until fundamentals load.");
  }

  // 7. Ownership / governance proxy — promoter holding, fundamentals only.
  if (fund?.promoter != null) {
    const p = fund.promoter;
    const status: HealthStatus = p >= 50 ? "strong" : p >= 30 ? "ok" : p >= 15 ? "watch" : "weak";
    pillars.push(pillar("governance", "healthGovernance", status,
      `Promoters hold ${fmtPct(p)} (latest quarter, Screener.in). ${p >= 50 ? "High promoter holding — owners have a large stake." : p >= 30 ? "Meaningful promoter holding." : "Low promoter holding — owners hold a small stake."}`,
      "fundamentals", `${fmtPct(p)}`));
    if (status === "weak") concerns.push(`Promoter holding is only ${fmtPct(p)} — owners hold a small stake.`);
  } else {
    pillars.push(pillar("governance", "healthGovernance", "unknown",
      "Promoter holding is not available — Screener.in data has not been loaded for this stock.",
      "unavailable"));
    dataGaps.push("Promoter holding is unavailable until fundamentals load.");
  }

  // 8. Volatility & risk — from price data (ATR, RSI).
  if (volPct > 4 || stock.rsi > 70 || stock.rsi < 30) {
    pillars.push(pillar("volatility", "healthVolatility", "watch",
      `Daily moves average ${volPct.toFixed(1)}% of price (ATR)${stock.rsi > 70 ? ` and RSI ${stock.rsi} is overbought` : stock.rsi < 30 ? ` and RSI ${stock.rsi} is oversold` : ""} — expect sharp swings.`,
      "price", `ATR ${volPct.toFixed(1)}%`));
    concerns.push(`Volatile — average daily move is ${volPct.toFixed(1)}% of the price.`);
  } else {
    pillars.push(pillar("volatility", "healthVolatility", "ok",
      `Daily moves average ${volPct.toFixed(1)}% of price (ATR); RSI ${stock.rsi} is in a normal range — no extreme swing warning from price.`,
      "price", `ATR ${volPct.toFixed(1)}%`));
  }

  // Overall: average of the pillars that have data.
  const scored = pillars.filter((p) => p.status !== "unknown");
  const overallScore = scored.length
    ? Math.round(scored.reduce((a, p) => a + STATUS_SCORE[p.status as Exclude<HealthStatus, "unknown">], 0) / scored.length)
    : null;
  const overall: HealthStatus =
    overallScore == null ? "unknown" : overallScore >= 75 ? "strong" : overallScore >= 60 ? "ok" : overallScore >= 45 ? "watch" : "weak";

  if (stock.sample) {
    dataGaps.push("Sample data — the live feed failed, so these figures are illustrative only.");
  }
  if (stock.bars > 0 && stock.bars < 200) {
    dataGaps.push(`Only ${stock.bars} daily bars loaded, so the 200-day average is not real yet.`);
  }

  return {
    symbol: stock.symbol,
    name: stock.name,
    sector: stock.sector,
    overallScore,
    overall,
    pillars,
    strengths,
    concerns,
    dataGaps,
    priceAsOf: stock.dataAsOf || "",
    fundAsOf: fund?.fetchedAt ?? null,
    sample: stock.sample,
  };
}

/** One-line health verdict for a stock, for lists and the Genie snapshot. */
export function healthSummary(h: CompanyHealth): string {
  const label = h.overall === "strong" ? "Strong" : h.overall === "ok" ? "OK" : h.overall === "watch" ? "Needs watching" : h.overall === "weak" ? "Weak" : "Unknown — not enough data";
  const score = h.overallScore != null ? ` ${h.overallScore}/100` : "";
  const known = h.pillars.filter((p) => p.status !== "unknown").length;
  return `${h.symbol}: ${label}${score} (${known} of ${h.pillars.length} health checks have data${h.concerns.length ? `; watch: ${h.concerns[0]}` : ""}).`;
}
