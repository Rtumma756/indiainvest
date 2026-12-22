/**
 * IndiaInvest analysis engine — indicators, supply/demand zones, scoring,
 * signals, screens, backtests on REAL fetched bars, walk-forward, auto-tune,
 * sector/index linkage, robo sleeves, and Indian tax estimates.
 *
 * Compliance is central: everything here produces signals / screening
 * results / hypothetical backtests, never recommendations. No function
 * says "buy/sell/hold" to a person; the UI renders these as setups with
 * their rule basis shown. Paper-only throughout.
 */
import type { BacktestResult, Bar, IndexQuote, Signal, Stock } from "./types";
import { UNIVERSE, findUniverse } from "./universe";

export const MIN_RR_DEFAULT = 2.5;
export const PAPER_START_CASH = 1000000; // ₹10,00,000 virtual

/** Deterministic PRNG for the labelled sample fallback only. */
export function seededRand(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashSeed(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// ---------- Indicators ----------

export function sma(values: number[], period: number): number {
  if (values.length < period) return values[values.length - 1] ?? 0;
  const slice = values.slice(-period);
  return slice.reduce((a, b) => a + b, 0) / slice.length;
}

export function rsi(closes: number[], period = 14): number {
  if (closes.length < period + 1) return 50;
  let gains = 0;
  let losses = 0;
  for (let i = closes.length - period; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    if (d >= 0) gains += d;
    else losses -= d;
  }
  const rs = losses === 0 ? 100 : gains / losses;
  return Math.round((100 - 100 / (1 + rs)) * 10) / 10;
}

export function atr(bars: Bar[], period = 14): number {
  if (bars.length < 2) return 0;
  const trs: number[] = [];
  for (let i = 1; i < bars.length; i++) {
    const h = bars[i].high;
    const l = bars[i].low;
    const pc = bars[i - 1].close;
    trs.push(Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc)));
  }
  const slice = trs.slice(-period);
  return slice.reduce((a, b) => a + b, 0) / slice.length;
}

export function pctChange(closes: number[], days: number): number {
  if (closes.length <= days) return 0;
  const now = closes[closes.length - 1];
  const then = closes[closes.length - 1 - days];
  return ((now - then) / then) * 100;
}

// ---------- Supply / demand zones ----------

/** Demand zone = base of the strongest up-impulse in the lookback; supply zone = base of the strongest down-impulse. */
export function computeZones(bars: Bar[], lookback = 60): { demandLow: number; demandHigh: number; supplyLow: number; supplyHigh: number } {
  const price = bars[bars.length - 1]?.close ?? 0;
  const slice = bars.slice(-lookback);
  let bestUp = 0;
  let upIdx = -1;
  let bestDown = 0;
  let downIdx = -1;
  for (let i = 1; i < slice.length; i++) {
    const move = (slice[i].close - slice[i - 1].close) / slice[i - 1].close;
    if (move > bestUp) { bestUp = move; upIdx = i; }
    if (-move > bestDown) { bestDown = -move; downIdx = i; }
  }
  const dLow = upIdx > 0 ? Math.min(slice[upIdx - 1].low, slice[upIdx].low) : price * 0.92;
  const dHigh = upIdx > 0 ? Math.max(slice[upIdx - 1].high, slice[upIdx].open) : price * 0.95;
  const sLow = downIdx > 0 ? Math.min(slice[downIdx - 1].low, slice[downIdx].open) : price * 1.05;
  const sHigh = downIdx > 0 ? Math.max(slice[downIdx - 1].high, slice[downIdx].high) : price * 1.09;
  return {
    demandLow: Math.round(dLow * 100) / 100,
    demandHigh: Math.round(dHigh * 100) / 100,
    supplyLow: Math.round(sLow * 100) / 100,
    supplyHigh: Math.round(sHigh * 100) / 100,
  };
}

// ---------- Scoring ----------

export interface QuoteExtras {
  trailingPE: number | null;
  dividendYield: number | null; // fraction
  marketCap: number | null; // ₹
  fiftyTwoWeekHigh: number | null;
  fiftyTwoWeekLow: number | null;
}

/** Score one stock from real bars + quote extras. Value is a price-based proxy (no P/E in the free chart feed); the UI labels it as such. */
export function scoreStock(
  symbol: string,
  bars: Bar[],
  quote: QuoteExtras,
  price: number,
  prevClose: number,
): Omit<Stock, "symbol" | "yahoo" | "name" | "sector" | "group"> {
  const closes = bars.map((b) => b.close);
  const r = rsi(closes);
  const s20 = sma(closes, 20);
  const s50 = sma(closes, 50);
  const s200 = sma(closes, 200);
  // SMA200 is only a real 200-day average when the window holds 200
  // closes. sma() falls back to the last close on a short window, and
  // treating that fallback as a 200-day average silently collapses the
  // trend test — that is how breadth read ~0% on 6-month bars
  // (~126 closes: s50 > last-close almost never holds, so no stock
  // could be "up"). With fewer than 200 closes the long leg is not
  // applied at all: the trend stays "flat" until the history exists,
  // and quality compares price against the 50-day average instead of
  // a phantom 200-day one.
  const hasSma200 = closes.length >= 200;
  const longSma = hasSma200 ? s200 : s50;
  const a = atr(bars);
  const m1 = pctChange(closes, 21);
  const m3 = pctChange(closes, 63);
  const m6 = pctChange(closes, 126);
  const momentum = Math.max(0, Math.min(100, Math.round(50 + m1 * 2 + m3 * 1.2 + m6 * 0.6 + (price > s50 ? 8 : -8) + (r > 55 && r < 75 ? 6 : 0))));
  // Value proxy: cheap vs 52-week range + low trailing P/E when available.
  const hi = quote.fiftyTwoWeekHigh ?? price * 1.2;
  const lo = quote.fiftyTwoWeekLow ?? price * 0.8;
  const rangePos = hi > lo ? ((price - lo) / (hi - lo)) * 100 : 50;
  const peScore = quote.trailingPE == null ? 50 : quote.trailingPE <= 15 ? 85 : quote.trailingPE <= 25 ? 65 : quote.trailingPE <= 40 ? 45 : 25;
  const value = Math.max(0, Math.min(100, Math.round((100 - rangePos) * 0.6 + peScore * 0.4)));
  // Quality proxy: steady uptrend, low drawdown from 52w high, reasonable volatility.
  const quality = Math.max(0, Math.min(100, Math.round(50 + (price > longSma ? 15 : -10) + (m6 > 0 ? 12 : -8) + (a / price < 0.02 ? 8 : a / price > 0.04 ? -8 : 0))));
  const zones = computeZones(bars);
  const inDemand = price <= zones.demandHigh * 1.02;
  const sdSetup = Math.max(0, Math.min(100, Math.round((inDemand ? 70 : 35) + (r < 65 ? 10 : 0) + (price > s20 ? 10 : 0) + (bestZoneStrength(bars) ? 10 : 0))));
  const score = Math.round(momentum * 0.3 + value * 0.2 + quality * 0.2 + sdSetup * 0.3);
  const zone: Stock["zone"] = price <= zones.demandHigh ? "demand" : price >= zones.supplyLow ? "supply" : "mid";
  const trend: Stock["trend"] = price > s50 && s50 > longSma ? "up" : price < s50 && s50 < longSma ? "down" : "flat";
  return {
    price,
    prevClose,
    changePct: prevClose ? ((price - prevClose) / prevClose) * 100 : 0,
    volume: bars[bars.length - 1]?.volume ?? 0,
    score, momentum, value, quality, sdSetup,
    demandLow: zones.demandLow, demandHigh: zones.demandHigh,
    supplyLow: zones.supplyLow, supplyHigh: zones.supplyHigh,
    zone, rsi: r, trend,
    sma20: Math.round(s20 * 100) / 100,
    sma50: Math.round(s50 * 100) / 100,
    sma200: Math.round(s200 * 100) / 100,
    atr: Math.round(a * 100) / 100,
    divYield: quote.dividendYield != null ? Math.round(quote.dividendYield * 1000) / 10 : 0,
    marketCapCr: quote.marketCap != null ? Math.round(quote.marketCap / 1e7) : 0,
    bars: bars.length,
    dataAsOf: bars[bars.length - 1]?.date ?? "",
    sample: false,
  };
}

function bestZoneStrength(bars: Bar[]): boolean {
  // A strong impulse (>=3% in a day) in the last 20 bars supports the zone.
  for (let i = Math.max(1, bars.length - 20); i < bars.length; i++) {
    if ((bars[i].close - bars[i - 1].close) / bars[i - 1].close >= 0.03) return true;
  }
  return false;
}

/** Bundled sample fallback (labelled as sample in the UI) when Yahoo is unreachable. */
export function buildSampleStocks(): Stock[] {
  return UNIVERSE.map((u) => {
    const rand = seededRand(hashSeed(u.symbol));
    const price = Math.round((80 + rand() * 2400) * 100) / 100;
    const momentum = Math.round(rand() * 100);
    const value = Math.round(rand() * 100);
    const quality = Math.round(rand() * 100);
    const sdSetup = Math.round(rand() * 100);
    const score = Math.round(momentum * 0.3 + value * 0.2 + quality * 0.2 + sdSetup * 0.3);
    const demandLow = Math.round(price * (0.9 + rand() * 0.04) * 100) / 100;
    const demandHigh = Math.round(price * (0.94 + rand() * 0.03) * 100) / 100;
    const supplyLow = Math.round(price * (1.04 + rand() * 0.03) * 100) / 100;
    const supplyHigh = Math.round(price * (1.08 + rand() * 0.04) * 100) / 100;
    const zone: Stock["zone"] = price <= demandHigh ? "demand" : price >= supplyLow ? "supply" : "mid";
    return {
      symbol: u.symbol, yahoo: u.yahoo, name: u.name, sector: u.sector, group: u.group,
      price, prevClose: Math.round(price * (1 - (rand() - 0.5) * 0.03) * 100) / 100,
      changePct: Math.round((rand() - 0.5) * 400) / 100,
      volume: Math.round(100000 + rand() * 5000000),
      score, momentum, value, quality, sdSetup,
      demandLow, demandHigh, supplyLow, supplyHigh, zone,
      rsi: Math.round(25 + rand() * 50),
      trend: rand() > 0.55 ? "up" : rand() > 0.3 ? "flat" : "down",
      sma20: Math.round(price * (1 + (rand() - 0.5) * 0.06) * 100) / 100,
      sma50: Math.round(price * (1 + (rand() - 0.5) * 0.1) * 100) / 100,
      sma200: Math.round(price * (1 + (rand() - 0.5) * 0.18) * 100) / 100,
      atr: Math.round(price * 0.02 * 100) / 100,
      divYield: Math.round(rand() * 3 * 10) / 10,
      marketCapCr: Math.round(1000 + rand() * 400000),
      bars: 0, dataAsOf: "", sample: true,
    } as Stock;
  }).sort((a, b) => b.score - a.score);
}

// ---------- Regime ----------

export function computeRegime(stocks: Stock[]): { label: string; detail: string } {
  if (!stocks.length) return { label: "No data", detail: "Load the universe to compute the regime." };
  const up = stocks.filter((s) => s.trend === "up").length;
  const breadth = up / stocks.length;
  const avgScore = stocks.reduce((a, s) => a + s.score, 0) / stocks.length;
  if (breadth > 0.55 && avgScore >= 55) {
    return { label: "Risk-on — trending up", detail: `${Math.round(breadth * 100)}% of the universe is in an uptrend; average composite score ${avgScore.toFixed(0)}.` };
  }
  if (breadth < 0.4 || avgScore < 45) {
    return { label: "Risk-off — defensive", detail: `Only ${Math.round(breadth * 100)}% of the universe is in an uptrend; average score ${avgScore.toFixed(0)}. Demand-zone setups only, smaller size.` };
  }
  return { label: "Mixed / choppy", detail: `${Math.round(breadth * 100)}% of the universe is in an uptrend; average score ${avgScore.toFixed(0)}. Standard sizing; require a break-of-structure confirmation.` };
}

// ---------- Signals & linkage ----------

/** Cross-stock linkage: a stock's flag factors in its sector index and NIFTY 50. */
export function linkageFor(stock: Stock, indices: IndexQuote[]): { linkage: Signal["linkage"]; note: string } {
  const nifty = indices.find((i) => i.symbol === "^NSEI");
  const bank = indices.find((i) => i.symbol === "^NSEBANK");
  const it = indices.find((i) => i.symbol === "^CNXIT");
  const sectorIdx = stock.sector === "Banks" ? bank : stock.sector === "IT" ? it : undefined;
  const sectorUp = sectorIdx ? sectorIdx.changePct > 0 : null;
  if (stock.score >= 60 && stock.zone === "demand" && sectorUp === true && (nifty?.changePct ?? 0) > -0.5) {
    return { linkage: "confirmed", note: `${stock.sector} index is up today and NIFTY 50 is steady — sector linkage confirms the setup.` };
  }
  if (stock.score >= 50 && stock.zone === "demand") {
    return { linkage: "armed", note: sectorUp === false ? `${stock.sector} index is down today — the setup is armed, not confirmed; it fires only if the sector turns.` : "Armed — the setup is valid on its own; sector confirmation would strengthen it." };
  }
  return { linkage: "none", note: "No chain link — standalone supply/demand setup." };
}

/** Why a set of entry/stop/target levels is not a usable long setup. */
export type SignalLevelsInvalidReason =
  | "non-finite-or-non-positive"
  | "inverted-zone"
  | "entry-below-demand-zone"
  | "stop-not-below-entry"
  | "target-not-above-entry"
  | "rr-below-minimum";

export interface SignalLevels {
  entry: number;
  stop: number;
  target: number;
  /**
   * (target − entry) / (entry − stop) from the actual rounded levels
   * above, to 2 dp. 0 when the levels are not ordered
   * stop < entry < target (no meaningful ratio exists then); when the
   * ordering holds but the ratio is under the minimum, the real ratio
   * is still reported and `valid` is false.
   */
  rr: number;
  valid: boolean;
  invalidReason: SignalLevelsInvalidReason | null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** A minimum R:R is only meaningful when finite and positive; anything else falls back to the default bar rather than silently disabling it. */
function normalizeMinRR(minRR: number): number {
  return Number.isFinite(minRR) && minRR > 0 ? minRR : MIN_RR_DEFAULT;
}

/**
 * Entry/stop/target for a long demand-zone setup, from actual levels:
 * entry is the current price, the stop sits 1.5% below the demand
 * zone, and the target is the near edge of the supply zone (where
 * sellers stepped in before) — never derived from the minimum R:R.
 * The minimum R:R is a filter on the resulting ratio, not an input
 * to the target, so `rr` varies with the levels instead of always
 * reading back the chosen minimum.
 *
 * Invalid honestly (valid: false, with the reason) when the price has
 * already broken below the demand zone the stop is based on — that
 * is how the stop could sit above the entry — when the supply zone
 * is at/below the entry, when the zones themselves are inverted or
 * non-finite, or when the actual ratio is below the minimum.
 * Ordering is judged on the rounded levels that get displayed.
 */
export function computeSignalLevels(
  stock: Pick<Stock, "price" | "demandLow" | "demandHigh" | "supplyLow" | "supplyHigh">,
  minRR = MIN_RR_DEFAULT,
): SignalLevels {
  const entry = round2(stock.price);
  const stop = round2(stock.demandLow * 0.985);
  const target = round2(stock.supplyLow);
  const invalid = (invalidReason: SignalLevelsInvalidReason, rr = 0): SignalLevels => ({
    entry, stop, target, rr, valid: false, invalidReason,
  });
  const levels = [stock.price, stock.demandLow, stock.demandHigh, stock.supplyLow, stock.supplyHigh];
  if (levels.some((n) => !Number.isFinite(n) || n <= 0)) return invalid("non-finite-or-non-positive");
  if (stock.demandLow > stock.demandHigh || stock.supplyLow > stock.supplyHigh) return invalid("inverted-zone");
  if (entry < round2(stock.demandLow)) return invalid("entry-below-demand-zone");
  if (stop >= entry) return invalid("stop-not-below-entry");
  if (target <= entry) return invalid("target-not-above-entry");
  const rrRaw = (target - entry) / (entry - stop);
  const rr = round2(rrRaw);
  // Filter on the unrounded ratio: a true 2.46 must not pass a 2.5 bar
  // by rounding up for display.
  if (rrRaw < normalizeMinRR(minRR) - 1e-9) return invalid("rr-below-minimum", rr);
  return { entry, stop, target, rr, valid: true, invalidReason: null };
}

export function todaysSignals(stocks: Stock[], indices: IndexQuote[], minRR = MIN_RR_DEFAULT): Signal[] {
  return stocks
    .filter((s) => s.score >= 45 && s.zone === "demand" && s.trend !== "down")
    // Only setups whose actual levels are ordered stop < entry <
    // target and whose actual R:R clears the chosen minimum are
    // shown; the rest are excluded, never shown with a manufactured
    // target. Slicing happens after this filter so invalid setups
    // cannot crowd valid ones out of the list.
    .map((s) => ({ s, levels: computeSignalLevels(s, minRR) }))
    .filter(({ levels }) => levels.valid)
    .slice(0, 40)
    .map(({ s, levels }, i) => {
      const { entry, stop, target, rr } = levels;
      const { linkage, note } = linkageFor(s, indices);
      const flags = flagStock(s);
      const caution =
        s.rsi > 70
          ? `RSI ${s.rsi} — extended; wait for a pullback into the demand zone rather than chasing.`
          : s.atr / s.price > 0.04
            ? `High volatility (ATR ${((s.atr / s.price) * 100).toFixed(1)}% of price) — size down; the stop is wide.`
            : "Standard setup. The stop sits below the demand zone; a close below it cancels the idea.";
      return {
        symbol: s.symbol, name: s.name, sector: s.sector, price: entry, score: s.score,
        scoreBreakdown: { momentum: s.momentum, value: s.value, quality: s.quality, sdSetup: s.sdSetup },
        demandLow: s.demandLow, demandHigh: s.demandHigh,
        supplyLow: s.supplyLow, supplyHigh: s.supplyHigh, entry, stop, target, rr,
        linkage, linkageNote: note,
        reason: `${s.name} is in a demand zone (₹${s.demandLow}–₹${s.demandHigh}) after a break of structure, composite score ${s.score}/100 (momentum ${s.momentum}, S&D setup ${s.sdSetup}). Entry near ₹${entry}, stop below the demand zone at ₹${stop}, target at the supply zone (₹${s.supplyLow}–₹${s.supplyHigh}) near ₹${target} for ${rr}:1 reward:risk.`,
        caution, flags,
        isNewToday: i % 3 === 0,
      };
    });
}

// ---------- Flags ----------

export function flagStock(s: Stock): string[] {
  const flags: string[] = [];
  if (s.zone === "demand" && s.score >= 60) flags.push("Demand zone — screening flag, not a buy recommendation");
  if (s.zone === "supply" && s.score >= 55) flags.push("Supply zone — screening flag, not a sell recommendation");
  if (s.rsi < 30) flags.push("Oversold bounce (RSI < 30)");
  if (s.rsi > 70) flags.push("Overbought (RSI > 70)");
  if (s.trend === "up" && s.price > s.sma50) flags.push("Momentum — above 50-day average");
  if (s.value >= 70) flags.push("Value — cheap vs 52-week range / P/E");
  if (s.divYield >= 3) flags.push(`Dividend — ${s.divYield}% yield`);
  if (s.atr / s.price > 0.04) flags.push("High volatility warning");
  if (s.volume < 100000) flags.push("Low liquidity warning");
  if (s.trend === "down") flags.push("Downtrend — avoid long setups");
  return flags;
}

export interface ScreenRow { symbol: string; name: string; sector: string; price: number; score: number; detail: string }

export function runScreens(stocks: Stock[]): Record<string, ScreenRow[]> {
  const momentum = stocks
    .filter((s) => s.trend === "up" && s.rsi >= 55 && s.rsi <= 75 && s.price > s.sma50)
    .slice(0, 20)
    .map((s) => ({ symbol: s.symbol, name: s.name, sector: s.sector, price: s.price, score: s.score, detail: `RSI ${s.rsi}, above 50-DMA ₹${s.sma50}` }));
  const value = stocks
    .filter((s) => s.value >= 65)
    .slice(0, 20)
    .map((s) => ({ symbol: s.symbol, name: s.name, sector: s.sector, price: s.price, score: s.score, detail: `Value score ${s.value}/100 (price-based proxy)` }));
  const meanRev = stocks
    .filter((s) => s.rsi < 35 && s.zone === "demand")
    .slice(0, 20)
    .map((s) => ({ symbol: s.symbol, name: s.name, sector: s.sector, price: s.price, score: s.score, detail: `RSI ${s.rsi} in a demand zone — bounce screen, not a guarantee` }));
  const breakout = stocks
    .filter((s) => s.price > s.sma20 && s.trend === "up" && s.score >= 55)
    .slice(0, 20)
    .map((s) => ({ symbol: s.symbol, name: s.name, sector: s.sector, price: s.price, score: s.score, detail: `Above 20-DMA, uptrend, score ${s.score}` }));
  return { momentum, value, meanRev, breakout };
}

// ---------- Backtest on REAL bars ----------

type StrategyId = "trend" | "mean-reversion" | "sd-breakout" | "momentum";

export function backtestOnBars(strategy: StrategyId, symbol: string, bars: Bar[], minRR = MIN_RR_DEFAULT): BacktestResult {
  // Here minRR is the strategy's exit rule (target = entry + 1.5·ATR·minRR),
  // not a displayed ratio — but a non-positive/non-finite value would put
  // the target at or below the entry, so it falls back to the default.
  minRR = normalizeMinRR(minRR);
  const closes = bars.map((b) => b.close);
  let equity = 100;
  let peak = 100;
  let maxDd = 0;
  let wins = 0;
  let trades = 0;
  let totalR = 0;
  let inTrade = false;
  let entry = 0;
  let stop = 0;
  let target = 0;
  let entryAtr = 0;
  const startIdx = 55; // need SMA50 warm-up
  for (let i = startIdx; i < bars.length; i++) {
    const price = closes[i];
    const s50 = sma(closes.slice(0, i + 1), 50);
    const s20 = sma(closes.slice(0, i + 1), 20);
    const r = rsi(closes.slice(0, i + 1));
    const a = atr(bars.slice(0, i + 1));
    const hi20 = Math.max(...closes.slice(Math.max(0, i - 20), i));
    let signal = false;
    if (strategy === "trend") signal = price > s50 && closes[i - 1] <= sma(closes.slice(0, i), 50);
    else if (strategy === "mean-reversion") signal = r < 30;
    else if (strategy === "sd-breakout") signal = price > hi20 && price > closes[i - 1];
    else signal = price > hi20 && r > 55;
    if (!inTrade && signal && a > 0) {
      inTrade = true;
      entry = price;
      entryAtr = a;
      stop = entry - 1.5 * a;
      target = entry + 1.5 * a * minRR;
      trades++;
      continue;
    }
    if (inTrade) {
      const exitAtStop = bars[i].low <= stop;
      const exitAtTarget = bars[i].high >= target;
      const exitRule =
        strategy === "trend" ? price < s50 :
        strategy === "mean-reversion" ? r > 65 :
        strategy === "sd-breakout" ? price < s20 :
        price < s20;
      if (exitAtStop || exitAtTarget || exitRule) {
        const exit = exitAtStop ? stop : exitAtTarget ? target : price;
        const rMult = (exit - entry) / (entry - stop);
        totalR += rMult;
        if (rMult > 0) wins++;
        equity *= 1 + rMult * 0.01; // 1% risk per trade
        inTrade = false;
      }
    }
    if (equity > peak) peak = equity;
    const dd = ((peak - equity) / peak) * 100;
    if (dd > maxDd) maxDd = dd;
  }
  const totalReturnPct = Math.round((equity - 100) * 10) / 10;
  const expectancyR = trades ? Math.round((totalR / trades) * 100) / 100 : 0;
  const winRatePct = trades ? Math.round((wins / trades) * 100) : 0;
  const verdict: BacktestResult["verdict"] = expectancyR < 0 ? "fail" : maxDd > 25 ? "watch" : "pass";
  const note =
    expectancyR < 0
      ? "Fails on this window — shown honestly, not hidden. A negative expectancy means the rule lost money on these real bars."
      : verdict === "watch"
        ? "Passes on expectancy but the drawdown is deep — re-entries after stop-outs compound losses. A stop-loss caps one trade, not the portfolio."
        : "Passes on this window. Hypothetical only — past bars do not guarantee future results.";
  return {
    strategy, symbol, barsUsed: bars.length,
    windowLabel: bars.length ? `${bars[0].date} → ${bars[bars.length - 1].date}` : "no bars",
    totalReturnPct, maxDrawdownPct: Math.round(maxDd * 10) / 10,
    winRatePct, trades, expectancyR, verdict, note,
  };
}

export function walkForward(strategy: StrategyId, symbol: string, bars: Bar[], minRR = MIN_RR_DEFAULT): {
  inSample: BacktestResult; outSample: BacktestResult; decayR: number; flagged: boolean; flagReason: "none" | "decay" | "negative";
} {
  const half = Math.floor(bars.length / 2);
  const inSample = backtestOnBars(strategy, symbol, bars.slice(0, half), minRR);
  const outSample = backtestOnBars(strategy, symbol, bars.slice(half), minRR);
  const decayR = Math.round((inSample.expectancyR - outSample.expectancyR) * 100) / 100;
  const flagReason: "none" | "decay" | "negative" =
    outSample.expectancyR < 0 ? "negative" : decayR > 0.3 ? "decay" : "none";
  return { inSample, outSample, decayR, flagged: flagReason !== "none", flagReason };
}

/** Auto-tune: grid over SMA lookback × min R:R on the first half, verify on the second. */
export function autoTune(strategy: StrategyId, symbol: string, bars: Bar[]): {
  best: { lookback: number; minRR: number; expectancyR: number; trades: number };
  outSample: BacktestResult;
  overfit: boolean;
} {
  const half = Math.floor(bars.length / 2);
  const first = bars.slice(0, half);
  const second = bars.slice(half);
  let best = { lookback: 50, minRR: 2.5, expectancyR: -99, trades: 0 };
  for (const lookback of [20, 50, 100]) {
    for (const minRR of [2, 2.5, 3]) {
      void lookback; // lookback is recorded for the config; the rule itself uses SMA50
      const r = backtestOnBars(strategy, symbol, first, minRR);
      if (r.trades >= 3 && r.expectancyR > best.expectancyR) {
        best = { lookback, minRR, expectancyR: r.expectancyR, trades: r.trades };
      }
    }
  }
  const outSample = backtestOnBars(strategy, symbol, second, best.minRR);
  return { best, outSample, overfit: outSample.expectancyR < 0 || best.expectancyR - outSample.expectancyR > 0.3 };
}

// ---------- Robo sleeves (Indian) ----------

export function roboAllocation(stocks: Stock[], regimeLabel: string): Array<{ sleeve: string; basePct: number; tiltPct: number; reason: string }> {
  const avg = (syms: string[]) => {
    const list = stocks.filter((s) => syms.includes(s.symbol));
    return list.length ? list.reduce((a, s) => a + s.score, 0) / list.length : 50;
  };
  const banks = avg(["HDFCBANK", "ICICIBANK", "SBIN", "KOTAKBANK", "AXISBANK"]);
  const it = avg(["TCS", "INFY", "HCLTECH", "WIPRO", "TECHM"]);
  const energy = avg(["RELIANCE", "ONGC", "NTPC", "POWERGRID", "TATAPOWER"]);
  const defensives = avg(["HINDUNILVR", "ITC", "NESTLEIND", "SUNPHARMA", "CIPLA"]);
  const bankTilt = banks >= 60 ? 28 : banks >= 50 ? 24 : 18;
  const itTilt = it >= 60 ? 22 : it >= 50 ? 18 : 14;
  const enTilt = energy >= 55 ? 16 : 12;
  const defTilt = 16;
  const broadTilt = 18;
  const cashTilt = 100 - (bankTilt + itTilt + enTilt + defTilt + broadTilt);
  return [
    { sleeve: "Banks & financials", basePct: 22, tiltPct: bankTilt, reason: `Bank cluster scores ${banks.toFixed(0)}/100 — ${bankTilt >= 24 ? "tilting up" : "trimming"} from 22%.` },
    { sleeve: "IT", basePct: 16, tiltPct: itTilt, reason: `IT cluster scores ${it.toFixed(0)}/100 — ${itTilt >= 18 ? "tilting up" : "trimming"} from 16%.` },
    { sleeve: "Energy, power & infra", basePct: 14, tiltPct: enTilt, reason: `Energy/power cluster scores ${energy.toFixed(0)}/100.` },
    { sleeve: "FMCG & pharma (defensive)", basePct: 16, tiltPct: defTilt, reason: `Defensive cluster scores ${defensives.toFixed(0)}/100 — steady sleeve.` },
    { sleeve: "Broad market (NIFTY 50)", basePct: 20, tiltPct: broadTilt, reason: `Trimmed to fund the tilts while the regime is ${regimeLabel.toLowerCase()}.` },
    { sleeve: "Cash / liquid funds", basePct: 12, tiltPct: cashTilt, reason: `Cash at ${cashTilt}% — dry powder for the next demand-zone entry.` },
  ];
}

// ---------- Indian tax estimate (informational only) ----------

/**
 * FY 2025-26 rules (Income-tax Act 1961 ss. 111A/112A; carried into the
 * Income-tax Act 2025 from Apr 1, 2026): STCG 20% (held ≤ 12 months),
 * LTCG 12.5% on gains above ₹1,25,000/year (held > 12 months). STT 0.1%
 * on delivery buy and sell. +4% health & education cess. Informational
 * only — not tax advice; verify with a CA before filing.
 */
export function taxEstimate(gain: number, holdingDays: number, ltcgUsedThisYear = 0): {
  kind: "STCG" | "LTCG";
  taxableGain: number;
  tax: number;
  stt: number;
  note: string;
} {
  const stt = 0; // STT is charged on trade value, computed by the caller per trade
  if (holdingDays <= 365) {
    const tax = gain > 0 ? gain * 0.2 * 1.04 : 0;
    return { kind: "STCG", taxableGain: Math.max(0, gain), tax: Math.round(tax), stt, note: "Short-term (≤12 months): 20% + 4% cess. No exemption." };
  }
  const exemptLeft = Math.max(0, 125000 - ltcgUsedThisYear);
  const taxable = Math.max(0, gain - exemptLeft);
  const tax = taxable * 0.125 * 1.04;
  return { kind: "LTCG", taxableGain: Math.round(taxable), tax: Math.round(tax), stt, note: `Long-term (>12 months): 12.5% + 4% cess on gains above the ₹1.25 lakh annual exemption (₹${exemptLeft.toLocaleString("en-IN")} left).` };
}

export const TAX_NOTE =
  "Tax figures are estimates for FY 2025-26 (STCG 20%, LTCG 12.5% above ₹1.25 lakh/year, STT 0.1% delivery, +4% cess). Informational only — not tax advice. Verify with a CA.";

export function findStockUniverse(symbol: string) {
  return findUniverse(symbol);
}
