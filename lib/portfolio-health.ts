/**
 * IndiaInvest Portfolio Health Monitor.
 *
 * For the user's paper portfolio / holdings: monitor each holding's
 * fundamentals, valuation, sector concentration and risk, and explain
 * what has changed since purchase — tied into the existing Thesis
 * Tracker (thesis weakened / holding / strengthened per holding) and
 * the Company Health + Risk Detector scores.
 *
 * Built ONLY from data the app already has:
 *  - live prices, scores, zones, trend, RSI, ATR (the engine);
 *  - Screener.in fundamentals where loaded (the same on-demand fetch
 *    Compare and Company Health use);
 *  - the user's own thesis records (price/score at creation).
 *
 * A verdict is WITHHELD (unknown) whenever the holding has no live
 * price or the feed is in sample mode — a confident call on thin or
 * sample data is never shown. Where fundamentals are missing, the
 * health read is price-only and the view says so plainly.
 * Nothing here is a recommendation.
 */
import type { PaperState, Stock } from "./types";
import type { Fundamentals } from "./fundamentals";
import { computeCompanyHealth, type CompanyHealth } from "./health";
import { evaluateThesis, thesisStatusLine, type Thesis, type ThesisCheck } from "./thesis";
import { detectPortfolioRisks, type RiskFlag, type RiskReport } from "./risk";
import { displaySector } from "./sectors";
import { zonePosition } from "./explain";
import { inr, inr0 } from "./format";

export type HoldingVerdict = "strengthened" | "holding" | "weakened" | "unknown";

export interface HoldingHealth {
  symbol: string;
  name: string;
  sector: string;
  qty: number;
  avgPrice: number;
  buyDate: string;
  /** Live price, or 0 when there is no live price. */
  price: number;
  value: number;
  /** P&L vs the average paper buy price, %, or null when unpriceable. */
  pnlPct: number | null;
  /** "live" when a real (non-sample) price loaded; otherwise withheld. */
  live: boolean;
  trend: Stock["trend"] | null;
  score: number | null;
  health: CompanyHealth | null;
  thesis: Thesis | null;
  thesisCheck: ThesisCheck | null;
  verdict: HoldingVerdict;
  verdictLine: string;
  /** What has changed since purchase, each line with its numbers. */
  changes: string[];
  /** What the app cannot say about this holding. */
  dataGaps: string[];
  /** Risk Detector flags that name this holding. */
  riskFlags: RiskFlag[];
}

export interface SectorSlice {
  sector: string;
  value: number;
  pctOfInvested: number;
  symbols: string[];
}

export interface PortfolioHealthReport {
  empty: boolean;
  totalValue: number;
  investedValue: number;
  cash: number;
  cashPct: number;
  holdings: HoldingHealth[];
  sectors: SectorSlice[];
  topHolding: { symbol: string; pct: number } | null;
  topSector: { sector: string; pct: number } | null;
  weightedAtrPct: number | null;
  downtrendCount: number;
  thesisCounts: { onTrack: number; review: number; broken: number; none: number };
  missingFundamentals: string[];
  risk: RiskReport;
  allLive: boolean;
  asOf: string;
}

function zoneLine(stock: Stock): string {
  const demand = zonePosition(stock.price, stock.demandLow, stock.demandHigh);
  const supply = zonePosition(stock.price, stock.supplyLow, stock.supplyHigh);
  if (demand.side === "in") {
    return `Price is in its demand zone (₹${stock.demandLow.toLocaleString("en-IN")}–₹${stock.demandHigh.toLocaleString("en-IN")}) — the area buyers stepped in before.`;
  }
  if (supply.side === "in") {
    return `Price is in its supply zone (₹${stock.supplyLow.toLocaleString("en-IN")}–₹${stock.supplyHigh.toLocaleString("en-IN")}) — the area sellers took over before.`;
  }
  if (supply.side === "above" || supply.side === "justAbove") {
    const pct = Math.round(supply.pct * 10) / 10;
    return supply.side === "justAbove"
      ? `Price is just above its supply zone by ${pct}% — close to where sellers took over before.`
      : `Price is ${pct}% above its supply zone — well past where sellers took over before.`;
  }
  if (demand.side === "below" || demand.side === "justBelow") {
    const pct = Math.round(demand.pct * 10) / 10;
    return demand.side === "justBelow"
      ? `Price is just below its demand zone by ${pct}% — close to where buyers stepped in before.`
      : `Price is ${pct}% below its demand zone — well under where buyers stepped in before.`;
  }
  return "Price is between its demand and supply zones.";
}

/**
 * Monitor the paper portfolio. `funds` maps symbol -> Screener.in
 * fundamentals (null when not loaded or the fetch failed); holdings
 * without fundamentals get a price-only health read and a stated gap.
 */
export function monitorPortfolioHealth(
  paper: PaperState,
  stocks: Stock[],
  theses: Thesis[],
  funds: Map<string, Fundamentals | null>,
): PortfolioHealthReport {
  const risk = detectPortfolioRisks(paper, stocks);
  const stockOf = (sym: string) => stocks.find((s) => s.symbol === sym) ?? null;
  const asOf = new Date().toISOString();

  const holdings: HoldingHealth[] = paper.positions.map((p) => {
    const stock = stockOf(p.symbol);
    const live = Boolean(stock && !stock.sample && stock.price > 0);
    const price = live && stock ? stock.price : 0;
    const value = price * p.qty;
    const pnlPct = live && p.avgPrice > 0 ? Math.round(((price - p.avgPrice) / p.avgPrice) * 1000) / 10 : null;
    const fund = funds.get(p.symbol) ?? null;
    const health = live && stock ? computeCompanyHealth(stock, fund) : null;
    const thesis = theses.find((t) => t.symbol === p.symbol) ?? null;
    const thesisCheck = thesis && stock ? evaluateThesis(thesis, stock) : null;

    const changes: string[] = [];
    const dataGaps: string[] = [];
    let verdict: HoldingVerdict = "unknown";
    let verdictLine = "";

    if (!live) {
      verdict = "unknown";
      verdictLine = "Cannot be checked — no live price for this holding right now. Refresh the data and check again.";
      changes.push("No live price — the holding cannot be checked until the data loads.");
      dataGaps.push("Live price unavailable (feed failed or the stock did not load).");
    } else if (stock) {
      // What has changed since purchase — price, trend, score, zone.
      const dir = pnlPct != null && pnlPct >= 0 ? "up" : "down";
      changes.push(
        pnlPct != null
          ? `Price is ${dir} ${Math.abs(pnlPct)}% since your paper buy (${inr(p.avgPrice)} → ${inr(price)}, bought ${p.buyDate}).`
          : `Price ${inr(price)}; no buy-price comparison available.`,
      );
      if (thesis && thesisCheck) {
        const sc = thesisCheck.scoreChange;
        changes.push(
          sc != null
            ? `Composite score ${thesis.scoreAtCreation} → ${stock.score} since you wrote the thesis (${sc >= 0 ? "+" : ""}${sc} points).`
            : "Composite score cannot be compared with the thesis — no starting score was recorded.",
        );
      } else {
        changes.push("No starting score recorded — write a thesis in Thesis Tracker to track the score from purchase.");
      }
      changes.push(
        stock.trend === "up"
          ? "Trend is up — price above its 50-day average."
          : stock.trend === "down"
            ? "Trend is down — price below its 50-day average and the average turning down."
            : "Trend is flat — price near its 50-day average, no clear direction.",
      );
      changes.push(zoneLine(stock));
      if (health) {
        if (health.concerns.length) changes.push(`Health watch: ${health.concerns[0]}`);
        else if (health.strengths.length) changes.push(`Health note: ${health.strengths[0]}`);
      }

      // Thesis verdict: strengthened / holding / weakened.
      const thesisReview = thesisCheck != null && thesisCheck.status === "review";
      const healthWeak = health?.overall === "weak";
      const deepFall = pnlPct != null && pnlPct <= -15;
      if (thesis?.status === "broken") {
        verdict = "weakened";
        verdictLine = "Thesis marked broken by you — the reason you bought no longer holds in your own words.";
      } else if (thesisReview || healthWeak || deepFall) {
        verdict = "weakened";
        const why: string[] = [];
        if (thesisReview) why.push(thesisStatusLine(thesisCheck!));
        if (healthWeak) why.push("Company Health reads weak.");
        if (deepFall) why.push(`Price is down ${Math.abs(pnlPct!)}% from your buy price.`);
        verdictLine = `Thesis weakened — ${why.join(" ")}`;
      } else if (
        health?.overall === "strong" &&
        pnlPct != null && pnlPct >= 5 &&
        (!thesisCheck || thesisCheck.status === "on-track")
      ) {
        verdict = "strengthened";
        verdictLine = thesis
          ? "Thesis strengthened — on track, health reads strong, and the price is up since you bought."
          : "Holding strengthened — health reads strong and the price is up since you bought (no thesis written).";
      } else {
        verdict = "holding";
        verdictLine = thesis
          ? thesisCheck?.status === "on-track"
            ? "Thesis holding — nothing in the data contradicts it."
            : "Thesis holding — no single change is decisive; re-read it against the changes above."
          : "Holding — no thesis written, and nothing in the data is decisive either way.";
      }

      if (!fund) {
        dataGaps.push("Fundamentals not loaded for this holding — the health read is price-only (no P/E, ROE, debt or cash flow).");
      } else if (health) {
        dataGaps.push(...health.dataGaps);
      }
      if (!thesis) {
        dataGaps.push("No thesis written for this holding — write one in Thesis Tracker to track your reasoning from purchase.");
      }
    }

    const riskFlags = risk.flags.filter((f) => f.symbols.includes(p.symbol));
    return {
      symbol: p.symbol,
      name: p.name,
      sector: stock ? displaySector(stock) : "—",
      qty: p.qty,
      avgPrice: p.avgPrice,
      buyDate: p.buyDate,
      price,
      value,
      pnlPct,
      live,
      trend: stock?.trend ?? null,
      score: stock?.score ?? null,
      health,
      thesis,
      thesisCheck,
      verdict,
      verdictLine,
      changes,
      dataGaps,
      riskFlags,
    };
  });

  // Portfolio-level concentration and risk summary.
  const investedValue = holdings.reduce((a, h) => a + h.value, 0);
  const totalValue = paper.cash + investedValue;
  const cashPct = totalValue > 0 ? (paper.cash / totalValue) * 100 : 100;
  const bySector = new Map<string, { value: number; symbols: string[] }>();
  for (const h of holdings) {
    const cur = bySector.get(h.sector) ?? { value: 0, symbols: [] };
    cur.value += h.value;
    cur.symbols.push(h.symbol);
    bySector.set(h.sector, cur);
  }
  const sectors: SectorSlice[] = [...bySector.entries()]
    .map(([sector, v]) => ({ sector, value: v.value, pctOfInvested: investedValue > 0 ? (v.value / investedValue) * 100 : 0, symbols: v.symbols }))
    .sort((a, b) => b.value - a.value);
  const topHolding = holdings.length && totalValue > 0
    ? (() => {
      const top = [...holdings].sort((a, b) => b.value - a.value)[0];
      return { symbol: top.symbol, pct: (top.value / totalValue) * 100 };
    })()
    : null;
  const topSector = sectors.length && sectors[0].pctOfInvested > 0
    ? { sector: sectors[0].sector, pct: sectors[0].pctOfInvested }
    : null;
  let weightedAtrPct: number | null = null;
  if (investedValue > 0) {
    let w = 0;
    for (const h of holdings) {
      const st = stockOf(h.symbol);
      if (!st || st.price <= 0) continue;
      w += (h.value / investedValue) * ((st.atr / st.price) * 100);
    }
    weightedAtrPct = Math.round(w * 10) / 10;
  }
  const downtrendCount = holdings.filter((h) => h.trend === "down").length;
  const thesisCounts = { onTrack: 0, review: 0, broken: 0, none: 0 };
  for (const h of holdings) {
    if (!h.thesis) thesisCounts.none++;
    else if (h.thesis.status === "broken") thesisCounts.broken++;
    else if (h.thesisCheck?.status === "review") thesisCounts.review++;
    else thesisCounts.onTrack++;
  }
  const missingFundamentals = holdings.filter((h) => h.live && !funds.get(h.symbol)).map((h) => h.symbol);
  const allLive = holdings.every((h) => h.live);

  return {
    empty: holdings.length === 0,
    totalValue,
    investedValue,
    cash: paper.cash,
    cashPct,
    holdings,
    sectors,
    topHolding,
    topSector,
    weightedAtrPct,
    downtrendCount,
    thesisCounts,
    missingFundamentals,
    risk,
    allLive,
    asOf,
  };
}

/** One-line portfolio verdict for the dashboard/summary. */
export function portfolioHealthLine(r: PortfolioHealthReport): string {
  if (r.empty) return "No paper holdings yet — buy a stock in Paper Trading to start monitoring it.";
  const weakened = r.holdings.filter((h) => h.verdict === "weakened").length;
  const strengthened = r.holdings.filter((h) => h.verdict === "strengthened").length;
  const unknown = r.holdings.filter((h) => h.verdict === "unknown").length;
  const bits: string[] = [`${r.holdings.length} holding${r.holdings.length > 1 ? "s" : ""}`, `${inr0(r.totalValue)} total`];
  if (strengthened) bits.push(`${strengthened} strengthened`);
  if (weakened) bits.push(`${weakened} weakened`);
  if (unknown) bits.push(`${unknown} cannot be checked`);
  if (r.topSector && r.topSector.pct >= 45) bits.push(`${r.topSector.sector} is ${r.topSector.pct.toFixed(0)}% of invested money`);
  return bits.join(" · ") + ".";
}
