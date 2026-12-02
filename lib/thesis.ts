/**
 * IndiaInvest Thesis Tracker (Phase 2).
 *
 * The signature feature: the user writes, per holding, why they bought
 * it and what would change their mind — stored in the browser only
 * (localStorage, like the paper account). The app then watches the
 * stock's own data (price vs the demand zone, trend, score) and nudges
 * the user to review when the facts move against the thesis. A thesis
 * is never auto-closed: only the user can mark it broken or delete it.
 * The nudge is a prompt to re-read the thesis, not a sell call.
 */
import type { Stock } from "./types";

export type ThesisStatus = "on-track" | "review" | "broken";

export interface Thesis {
  id: string;
  symbol: string;
  name: string;
  /** Why I bought — the user's own words. */
  why: string;
  /** What would change my mind — the user's own words. */
  changeMyMind: string;
  created: string; // YYYY-MM-DD
  updated: string; // YYYY-MM-DD
  priceAtCreation: number;
  scoreAtCreation: number;
  /** User-set. The app only ever suggests "review"; it never sets broken. */
  status: ThesisStatus;
}

export const THESES_KEY = "indiainvest-theses";

/** Load theses from localStorage (browser only). */
export function loadTheses(): Thesis[] {
  try {
    const raw = localStorage.getItem(THESES_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw) as Thesis[];
    if (!Array.isArray(arr)) return [];
    return arr.filter((t) => t && typeof t.symbol === "string" && typeof t.why === "string");
  } catch {
    return [];
  }
}

/** Save theses to localStorage (browser only). */
export function saveTheses(theses: Thesis[]): void {
  try {
    localStorage.setItem(THESES_KEY, JSON.stringify(theses));
  } catch {
    /* storage full or unavailable — theses stay in memory this session */
  }
}

export interface ThesisCheck {
  status: ThesisStatus;
  /** Plain-language nudges, each with the numbers behind it. */
  nudges: string[];
  /** Price move since the thesis was written, %. Null when unknown. */
  priceChangePct: number | null;
  /** Score move since the thesis was written. Null when unknown. */
  scoreChange: number | null;
}

/**
 * Check a thesis against the stock's current data. Returns "review"
 * when any nudge fires, "on-track" otherwise. "broken" is never
 * returned here — only the user can call a thesis broken.
 *
 * Nudges fire on facts the app already computes:
 *  - price closed below the demand zone (the buyers who stepped in
 *    there are gone);
 *  - trend turned down;
 *  - composite score fell 20+ points since the thesis was written;
 *  - price fell 15%+ from where the thesis was written;
 *  - RSI overbought (above 75) — the move may be extended.
 */
export function evaluateThesis(t: Thesis, stock: Stock | null): ThesisCheck {
  if (!stock) {
    return {
      status: "review",
      nudges: ["No live data for this stock right now — the thesis cannot be checked until the data loads. Refresh to retry."],
      priceChangePct: null,
      scoreChange: null,
    };
  }
  const nudges: string[] = [];
  const priceChangePct = t.priceAtCreation > 0
    ? Math.round(((stock.price - t.priceAtCreation) / t.priceAtCreation) * 1000) / 10
    : null;
  const scoreChange = stock.score - t.scoreAtCreation;

  if (stock.price < stock.demandLow) {
    nudges.push(
      `Price ₹${stock.price.toLocaleString("en-IN")} is below the demand zone (₹${stock.demandLow.toLocaleString("en-IN")}–₹${stock.demandHigh.toLocaleString("en-IN")}) — the buyers who stepped in there are gone.`,
    );
  }
  if (stock.trend === "down") {
    nudges.push("The trend has turned down — price below its 50-day average and the average turning down.");
  }
  if (scoreChange <= -20) {
    nudges.push(`Composite score fell ${Math.abs(scoreChange)} points since you wrote this thesis (${t.scoreAtCreation} → ${stock.score}).`);
  }
  if (priceChangePct != null && priceChangePct <= -15) {
    nudges.push(`Price is down ${Math.abs(priceChangePct)}% since you wrote this thesis (₹${t.priceAtCreation.toLocaleString("en-IN")} → ₹${stock.price.toLocaleString("en-IN")}).`);
  }
  if (stock.rsi >= 75) {
    nudges.push(`RSI ${stock.rsi} — the move is extended; the stock has run hard and fast.`);
  }
  if (stock.sample) {
    nudges.push("Sample data — the live feed failed, so this check uses illustrative figures only.");
  }
  return {
    status: nudges.length ? "review" : "on-track",
    nudges,
    priceChangePct,
    scoreChange,
  };
}

/** One-line status for lists: "Needs review — 2 things changed" etc. */
export function thesisStatusLine(check: ThesisCheck): string {
  if (check.status === "on-track") return "On track — nothing in the data contradicts the thesis.";
  return `Needs review — ${check.nudges.length} thing${check.nudges.length > 1 ? "s" : ""} changed since the thesis was written.`;
}
