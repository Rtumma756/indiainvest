/**
 * IndiaInvest Results Intelligence.
 *
 * When a company announces quarterly results, explain what improved,
 * what deteriorated, whether expectations were met, and what deserves
 * attention — built ONLY from the quarterly-results table the app
 * already fetches from Screener.in (lib/fundamentals.ts
 * `quarterly`: latest / previous / year-ago quarter). Nothing here
 * is a recommendation; it is a plain-language read of the numbers.
 *
 * Honest limits, stated in the output itself:
 *  - There are NO analyst estimates in the free feed, so whether
 *    expectations were met CANNOT be judged — the comparison is
 *    against the previous quarter and the same quarter last year,
 *    and the UI says so.
 *  - When the quarterly table is unavailable for a stock, the
 *    analysis is unavailable too — never a fabricated summary.
 *  - Screener.in serves standalone figures by default; the source
 *    and the as-of date travel with every analysis.
 */
import type { Fundamentals, QuarterData } from "./fundamentals";

export type ResultsVerdict = "stronger" | "mixed" | "weaker";

export type MetricDirection = "up" | "down" | "flat" | "unknown";

export interface ResultsMetric {
  id: "sales" | "profit" | "opm" | "eps";
  label: string;
  /** Latest-quarter value, formatted (₹ crore / % / ₹). */
  latest: string;
  /** % change vs the previous quarter (percentage points for OPM). */
  qoq: number | null;
  /** % change vs the year-ago quarter (percentage points for OPM). */
  yoy: number | null;
  direction: MetricDirection;
}

export interface ResultsAnalysis {
  available: boolean;
  reason?: "no-fundamentals" | "no-quarterly";
  symbol: string;
  latestLabel: string;
  prevLabel: string | null;
  yearAgoLabel: string | null;
  /** Screener.in fetch time (ISO), or null when fundamentals never loaded. */
  fetchedAt: string | null;
  source: string;
  metrics: ResultsMetric[];
  improved: string[];
  deteriorated: string[];
  flat: string[];
  verdict: ResultsVerdict | null;
  verdictLine: string;
  /** Why expectations cannot be judged from this feed. */
  expectationsNote: string;
  watchItems: string[];
  dataGaps: string[];
}

export const RESULTS_EXPECTATIONS_NOTE =
  "Whether expectations were met cannot be judged from the free feed — there are no analyst estimates in it. " +
  "This compares the latest quarter with the previous quarter and the same quarter last year instead.";

function fmtCr(v: number | null): string {
  return v == null ? "—" : `₹${v.toLocaleString("en-IN")} cr`;
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

/** % change, or null when either side is missing or the base is 0. */
function pctChange(now: number | null, before: number | null): number | null {
  if (now == null || before == null || before === 0) return null;
  return round1(((now - before) / Math.abs(before)) * 100);
}

function directionOf(chg: number | null, flatBand: number): MetricDirection {
  if (chg == null) return "unknown";
  if (Math.abs(chg) < flatBand) return "flat";
  return chg > 0 ? "up" : "down";
}

function metric(
  id: ResultsMetric["id"],
  label: string,
  latest: string,
  qoq: number | null,
  yoy: number | null,
  flatBand: number,
): ResultsMetric {
  // Year-on-year is the primary read; quarter-on-quarter decides only
  // when there is no year-ago quarter to compare with.
  const primary = yoy ?? qoq;
  return { id, label, latest, qoq, yoy, direction: directionOf(primary, flatBand) };
}

function changeText(chg: number | null, unit: "%" | "pp", basis: string): string {
  if (chg == null) return `no ${basis} comparison available`;
  const sign = chg > 0 ? "+" : "";
  return `${sign}${chg}${unit} ${basis}`;
}

/**
 * Analyse one stock's latest quarterly results. `fund` is the
 * Screener.in result (null when it has not been fetched or the fetch
 * failed). Never throws, never invents.
 */
export function analyzeResults(fund: Fundamentals | null): ResultsAnalysis {
  const symbol = fund?.symbol ?? "";
  if (!fund) {
    return {
      available: false, reason: "no-fundamentals", symbol,
      latestLabel: "", prevLabel: null, yearAgoLabel: null,
      fetchedAt: null, source: "Screener.in",
      metrics: [], improved: [], deteriorated: [], flat: [],
      verdict: null,
      verdictLine: "Fundamentals have not been loaded for this stock, so its results cannot be read yet.",
      expectationsNote: RESULTS_EXPECTATIONS_NOTE,
      watchItems: [],
      dataGaps: ["Fundamentals (including the quarterly table) have not been loaded for this stock."],
    };
  }
  const q = fund.quarterly;
  if (!q) {
    return {
      available: false, reason: "no-quarterly", symbol,
      latestLabel: "", prevLabel: null, yearAgoLabel: null,
      fetchedAt: fund.fetchedAt, source: "Screener.in",
      metrics: [], improved: [], deteriorated: [], flat: [],
      verdict: null,
      verdictLine: "The quarterly-results table could not be loaded from Screener.in for this stock, so its results cannot be summarised. This is a data gap, not a verdict.",
      expectationsNote: RESULTS_EXPECTATIONS_NOTE,
      watchItems: [],
      dataGaps: ["The quarterly-results table is unavailable for this stock — Screener.in did not return it."],
    };
  }

  const latest: QuarterData = q.latest;
  const prev: QuarterData | null = q.prevQuarter;
  const ago: QuarterData | null = q.yearAgo;
  const dataGaps: string[] = [];
  if (!prev) dataGaps.push("No previous quarter to compare with — quarter-on-quarter change is unavailable.");
  if (!ago) dataGaps.push("No year-ago quarter — year-on-year change is unavailable.");

  const metrics: ResultsMetric[] = [
    metric("sales", "Sales", fmtCr(latest.salesCr),
      pctChange(latest.salesCr, prev?.salesCr ?? null),
      pctChange(latest.salesCr, ago?.salesCr ?? null), 2),
    metric("profit", "Net profit", fmtCr(latest.netProfitCr),
      pctChange(latest.netProfitCr, prev?.netProfitCr ?? null),
      pctChange(latest.netProfitCr, ago?.netProfitCr ?? null), 2),
    metric("opm", "Operating margin", latest.opmPct == null ? "—" : `${latest.opmPct}%`,
      latest.opmPct != null && prev?.opmPct != null ? round1(latest.opmPct - prev.opmPct) : null,
      latest.opmPct != null && ago?.opmPct != null ? round1(latest.opmPct - ago.opmPct) : null, 0.5),
    metric("eps", "EPS", latest.eps == null ? "—" : `₹${latest.eps}`,
      pctChange(latest.eps, prev?.eps ?? null),
      pctChange(latest.eps, ago?.eps ?? null), 2),
  ];

  const improved: string[] = [];
  const deteriorated: string[] = [];
  const flat: string[] = [];
  const byId = (id: string) => metrics.find((m) => m.id === id)!;
  const sales = byId("sales");
  const profit = byId("profit");
  const opm = byId("opm");
  const eps = byId("eps");

  // Year-on-year first; quarter-on-quarter only when there is no
  // year-ago quarter. The basis is named in every line.
  const yoyBasis = ago ? "vs a year ago" : prev ? "vs the previous quarter" : "—";
  const push = (m: ResultsMetric, chg: number | null, unit: "%" | "pp") => {
    const line = `${m.label}: ${m.latest} (${changeText(chg, unit, yoyBasis)}).`;
    if (m.direction === "up") improved.push(line);
    else if (m.direction === "down") deteriorated.push(line);
    else if (m.direction === "flat") flat.push(`${m.label}: ${m.latest} — roughly flat ${yoyBasis}.`);
    // "unknown" (no comparison at all) is listed nowhere — the data
    // gap is stated in dataGaps instead of guessed at.
  };
  push(sales, sales.yoy ?? sales.qoq, "%");
  push(profit, profit.yoy ?? profit.qoq, "%");
  push(opm, opm.yoy ?? opm.qoq, "pp");
  push(eps, eps.yoy ?? eps.qoq, "%");

  // Verdict: year-on-year when available, quarter-on-quarter otherwise.
  const profitChg = profit.yoy ?? profit.qoq;
  const salesChg = sales.yoy ?? sales.qoq;
  const opmChg = opm.yoy ?? opm.qoq;
  let verdict: ResultsVerdict | null = null;
  let verdictLine = "";
  if (profitChg == null && salesChg == null && opmChg == null) {
    verdictLine = "Not enough quarterly data to judge these results — the key figures are missing.";
  } else {
    const basisNote = ago ? "" : " (quarter-on-quarter only — no year-ago quarter was available)";
    if (profitChg != null && profitChg > 0 && salesChg != null && salesChg > 0 && (opmChg == null || opmChg >= -0.5)) {
      verdict = "stronger";
      verdictLine = `The latest quarter (${latest.label}) looks stronger${basisNote}: sales and profit both grew, and margins held.`;
    } else if (profitChg != null && profitChg < 0 && (salesChg != null && salesChg < 0 || opmChg != null && opmChg < -0.5)) {
      verdict = "weaker";
      verdictLine = `The latest quarter (${latest.label}) looks weaker${basisNote}: profit fell and either sales or margins fell with it.`;
    } else {
      verdict = "mixed";
      verdictLine = `The latest quarter (${latest.label}) is mixed${basisNote}: some figures improved and some deteriorated — read the lists below, not the headline.`;
    }
  }

  // What deserves attention — concerns and checks, each with its number.
  const watchItems: string[] = [];
  if (salesChg != null && salesChg > 0 && profitChg != null && profitChg < 0) {
    watchItems.push(`Sales grew ${salesChg > 0 ? "+" : ""}${salesChg}% but profit fell ${profitChg}% — margins are being squeezed; check what costs rose.`);
  }
  if (opmChg != null && opmChg <= -2) {
    watchItems.push(`Operating margin fell ${Math.abs(opmChg)} points ${yoyBasis} — the business earns less on each rupee of sales.`);
  }
  if (salesChg != null && salesChg < 0) {
    watchItems.push(`Sales fell ${Math.abs(salesChg)}% ${yoyBasis} — demand or pricing is weaker.`);
  }
  if (profitChg != null && profitChg < 0) {
    watchItems.push(`Net profit fell ${Math.abs(profitChg)}% ${yoyBasis}.`);
  }
  if (eps.yoy != null && eps.yoy < 0) {
    watchItems.push(`Earnings per share fell ${Math.abs(eps.yoy)}% vs a year ago.`);
  }
  if (profitChg != null && profitChg > 0 && salesChg != null && salesChg <= 0) {
    watchItems.push("Profit grew while sales were flat or down — worth checking whether one-off income did the work.");
  }
  if (opmChg != null && opmChg >= 2) {
    watchItems.push(`Operating margin rose ${opmChg} points ${yoyBasis} — the business is earning more on each rupee of sales; check whether it is sustainable.`);
  }

  return {
    available: true,
    symbol,
    latestLabel: latest.label,
    prevLabel: prev?.label ?? null,
    yearAgoLabel: ago?.label ?? null,
    fetchedAt: fund.fetchedAt,
    source: "Screener.in",
    metrics,
    improved,
    deteriorated,
    flat,
    verdict,
    verdictLine,
    expectationsNote: RESULTS_EXPECTATIONS_NOTE,
    watchItems,
    dataGaps,
  };
}
