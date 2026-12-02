/**
 * IndiaInvest Risk Detector (Phase 2).
 *
 * Flags concentration, volatility, drawdown and stale-data risks in the
 * user's paper portfolio (and, from Phase 3, in a watchlist) — in plain
 * language, from numbers the app already has: paper positions and cash,
 * live prices, ATR, trend, score and data freshness. Nothing here is a
 * recommendation; a flag is a fact about the portfolio plus what it
 * means, in one sentence.
 */
import type { PaperState, Stock } from "./types";
import { displaySector } from "./sectors";

export type RiskSeverity = "high" | "medium" | "low";

export type RiskKind =
  | "concentration"
  | "sector"
  | "volatility"
  | "drawdown"
  | "stale"
  | "single"
  | "cash"
  | "downtrend";

export interface RiskFlag {
  id: string;
  kind: RiskKind;
  severity: RiskSeverity;
  /** Plain-language title, with the numbers baked in. */
  title: string;
  /** One sentence on what it means. */
  detail: string;
  /** Symbols involved, for linking. */
  symbols: string[];
}

export interface RiskReport {
  /** Total paper value (cash + holdings at live prices). */
  totalValue: number;
  investedValue: number;
  cash: number;
  cashPct: number;
  holdings: number;
  flags: RiskFlag[];
  highCount: number;
  mediumCount: number;
  lowCount: number;
  /** True when every holding had live data. */
  allLive: boolean;
}

function flag(id: string, kind: RiskKind, severity: RiskSeverity, title: string, detail: string, symbols: string[]): RiskFlag {
  return { id, kind, severity, title, detail, symbols };
}

function inr0(n: number): string {
  return `₹${Math.round(n).toLocaleString("en-IN")}`;
}

/**
 * Risk flags for the paper portfolio. `stocks` are the live scored
 * stocks; a holding with no live price is flagged stale, never valued
 * at a guessed price.
 */
export function detectPortfolioRisks(paper: PaperState, stocks: Stock[]): RiskReport {
  const flags: RiskFlag[] = [];
  const priceOf = (sym: string) => stocks.find((s) => s.symbol === sym);
  const positions = paper.positions.map((p) => {
    const live = priceOf(p.symbol);
    const cur = live?.price ?? 0;
    return { ...p, live, cur, value: p.qty * cur, invested: p.qty * p.avgPrice };
  });
  const investedValue = positions.reduce((a, p) => a + p.value, 0);
  const investedCost = positions.reduce((a, p) => a + p.invested, 0);
  const totalValue = paper.cash + investedValue;
  const cashPct = totalValue > 0 ? (paper.cash / totalValue) * 100 : 100;
  const allLive = positions.every((p) => p.live && !p.live.sample);

  if (!positions.length) {
    return {
      totalValue: paper.cash, investedValue: 0, cash: paper.cash, cashPct: 100,
      holdings: 0, flags: [], highCount: 0, mediumCount: 0, lowCount: 0, allLive: true,
    };
  }

  // Single-stock concentration.
  if (positions.length === 1) {
    const p = positions[0];
    flags.push(flag("single", "single", "high",
      `All of your paper money in one stock: ${p.symbol} is 100% of the invested ${inr0(investedValue)}.`,
      "One stock means one company's bad day is the whole portfolio's bad day. A spread across names and sectors softens that.",
      [p.symbol]));
  } else if (totalValue > 0) {
    const top = [...positions].sort((a, b) => b.value - a.value)[0];
    const topPct = (top.value / totalValue) * 100;
    if (topPct >= 40) {
      flags.push(flag("conc-top", "concentration", "high",
        `${top.symbol} is ${topPct.toFixed(0)}% of your paper portfolio (${inr0(top.value)} of ${inr0(totalValue)}).`,
        "One holding this large decides the portfolio's day. Anything above ~25% in one name is a concentration risk.",
        [top.symbol]));
    } else if (topPct >= 25) {
      flags.push(flag("conc-top", "concentration", "medium",
        `${top.symbol} is ${topPct.toFixed(0)}% of your paper portfolio (${inr0(top.value)} of ${inr0(totalValue)}).`,
        "A quarter or more in one name is a concentration to watch — it is not yet dominant, but it moves the total.",
        [top.symbol]));
    }
  }

  // Sector concentration (invested value by sector).
  const bySector = new Map<string, { value: number; syms: string[] }>();
  for (const p of positions) {
    const sec = p.live ? displaySector(p.live) : "—";
    const cur = bySector.get(sec) ?? { value: 0, syms: [] };
    cur.value += p.value;
    cur.syms.push(p.symbol);
    bySector.set(sec, cur);
  }
  if (investedValue > 0 && positions.length > 1) {
    const top = [...bySector.entries()].sort((a, b) => b[1].value - a[1].value)[0];
    const pct = (top[1].value / investedValue) * 100;
    if (pct >= 60) {
      flags.push(flag("conc-sector", "sector", "high",
        `${top[0]} is ${pct.toFixed(0)}% of what you have invested (${inr0(top[1].value)}).`,
        "When one sector dominates, a sector-wide fall hits the whole portfolio at once — the point of spreading across sectors is to avoid exactly that.",
        top[1].syms));
    } else if (pct >= 45) {
      flags.push(flag("conc-sector", "sector", "medium",
        `${top[0]} is ${pct.toFixed(0)}% of what you have invested (${inr0(top[1].value)}).`,
        "Nearly half the invested money sits in one sector. A sector shock would move the portfolio more than a single-stock shock.",
        top[1].syms));
    }
  }

  // Volatility: weighted average daily move (ATR%) and per-holding extremes.
  if (investedValue > 0) {
    let weightedAtr = 0;
    const hot: string[] = [];
    for (const p of positions) {
      if (!p.live || p.live.price <= 0) continue;
      const atrPct = (p.live.atr / p.live.price) * 100;
      weightedAtr += (p.value / investedValue) * atrPct;
      if (atrPct > 4) hot.push(`${p.symbol} (${atrPct.toFixed(1)}%/day)`);
    }
    if (weightedAtr > 3) {
      flags.push(flag("vol-port", "volatility", "medium",
        `Your holdings move about ${weightedAtr.toFixed(1)}% a day on average (ATR).`,
        "A volatile portfolio swings hard both ways. The same size position loses more on a bad day than a calm portfolio does.",
        positions.map((p) => p.symbol)));
    }
    if (hot.length) {
      flags.push(flag("vol-hot", "volatility", "low",
        `Very volatile holdings: ${hot.join(", ")}.`,
        "These names move more than 4% on an average day. Smaller size is the usual answer for a name that swings this much.",
        hot.map((h) => h.split(" ")[0])));
    }
  }

  // Drawdown per holding: current price vs average buy price.
  for (const p of positions) {
    if (!p.live || p.avgPrice <= 0 || p.cur <= 0) continue;
    const dd = ((p.cur - p.avgPrice) / p.avgPrice) * 100;
    if (dd <= -20) {
      flags.push(flag(`dd-${p.symbol}`, "drawdown", "high",
        `${p.symbol} is down ${Math.abs(dd).toFixed(1)}% from your average paper buy price (${inr0(p.avgPrice)} → ${inr0(p.cur)}).`,
        "A 20%+ fall from where you bought is a real drawdown. Check the thesis for this holding — is the reason you bought still true?",
        [p.symbol]));
    } else if (dd <= -10) {
      flags.push(flag(`dd-${p.symbol}`, "drawdown", "medium",
        `${p.symbol} is down ${Math.abs(dd).toFixed(1)}% from your average paper buy price (${inr0(p.avgPrice)} → ${inr0(p.cur)}).`,
        "A 10%+ fall is worth a look. Re-check the stock's health and whether anything in your thesis has changed.",
        [p.symbol]));
    }
  }

  // Downtrend holdings.
  const down = positions.filter((p) => p.live?.trend === "down").map((p) => p.symbol);
  if (down.length) {
    flags.push(flag("downtrend", "downtrend", down.length >= 3 ? "medium" : "low",
      `${down.length} holding${down.length > 1 ? "s" : ""} in a downtrend: ${down.join(", ")}.`,
      "A downtrend holding is moving against the paper position. It does not mean sell — it means the original reason needs a fresh look.",
      down));
  }

  // Stale data: a holding with no live price, or sample data.
  const stale = positions.filter((p) => !p.live || p.live.sample).map((p) => p.symbol);
  if (stale.length) {
    flags.push(flag("stale", "stale", "medium",
      `No live price for: ${stale.join(", ")}.`,
      "Risk numbers for these holdings use the last known price — or none at all. Refresh the data before trusting any figure about them.",
      stale));
  }

  // Cash drag / idle cash.
  if (cashPct >= 60 && investedCost > 0) {
    flags.push(flag("cash", "cash", "low",
      `${cashPct.toFixed(0)}% of the paper account is sitting in cash (${inr0(paper.cash)}).`,
      "Cash is safe, but it earns nothing in a paper account. This is a note, not a warning — holding cash while waiting for a setup is fine.",
      []));
  }

  const severityRank: Record<RiskSeverity, number> = { high: 0, medium: 1, low: 2 };
  flags.sort((a, b) => severityRank[a.severity] - severityRank[b.severity]);
  return {
    totalValue,
    investedValue,
    cash: paper.cash,
    cashPct,
    holdings: positions.length,
    flags,
    highCount: flags.filter((f) => f.severity === "high").length,
    mediumCount: flags.filter((f) => f.severity === "medium").length,
    lowCount: flags.filter((f) => f.severity === "low").length,
    allLive,
  };
}

/**
 * Risk flags for a watchlist (a set of symbols the user follows, not
 * necessarily owned). Covers downtrends, overbought RSI, high
 * volatility, low scores and stale data — plain language, from the
 * same live stock data.
 */
export function detectWatchlistRisks(symbols: string[], stocks: Stock[]): RiskFlag[] {
  const flags: RiskFlag[] = [];
  const found = symbols.map((s) => stocks.find((x) => x.symbol === s)).filter((x): x is Stock => Boolean(x));
  const missing = symbols.filter((s) => !stocks.some((x) => x.symbol === s));
  if (missing.length) {
    flags.push(flag("wl-missing", "stale", "medium",
      `No live data for: ${missing.join(", ")}.`,
      "These symbols did not load in this refresh, so nothing can be said about them right now. Refresh to retry.",
      missing));
  }
  const down = found.filter((s) => s.trend === "down");
  if (down.length) {
    flags.push(flag("wl-down", "downtrend", "low",
      `In a downtrend: ${down.map((s) => s.symbol).join(", ")}.`,
      "Price below the 50-day average and falling. A watchlist name in a downtrend is a name to wait on, not chase.",
      down.map((s) => s.symbol)));
  }
  const hot = found.filter((s) => s.rsi > 70);
  if (hot.length) {
    flags.push(flag("wl-overbought", "volatility", "low",
      `Overbought (RSI above 70): ${hot.map((s) => `${s.symbol} ${s.rsi}`).join(", ")}.`,
      "RSI above 70 means the stock has run hard and fast. It can keep running — but buying at an extended RSI is buying after the move.",
      hot.map((s) => s.symbol)));
  }
  const vol = found.filter((s) => s.price > 0 && s.atr / s.price > 0.04);
  if (vol.length) {
    flags.push(flag("wl-vol", "volatility", "low",
      `Very volatile: ${vol.map((s) => `${s.symbol} (${((s.atr / s.price) * 100).toFixed(1)}%/day)`).join(", ")}.`,
      "Average daily moves above 4% of price. Any position here needs a wide stop and a small size.",
      vol.map((s) => s.symbol)));
  }
  const weak = found.filter((s) => s.score < 45);
  if (weak.length) {
    flags.push(flag("wl-weak", "drawdown", "low",
      `Low composite score (under 45): ${weak.map((s) => `${s.symbol} ${s.score}`).join(", ")}.`,
      "The score combines momentum, value, quality and the S&D setup. Under 45 means most of the screen's checks are failing right now.",
      weak.map((s) => s.symbol)));
  }
  return flags;
}
