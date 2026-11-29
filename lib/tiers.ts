/**
 * Freemium tier flags. Everything is free today; paid tiers are flags in
 * code only — no billing, no paywall, no accounts. When a paid tier ships,
 * flip the flags here and gate the feature at the call site.
 */
export type Tier = "free" | "plus" | "pro";

export const CURRENT_TIER: Tier = "free";

export const FEATURES = {
  rankingsTop200: true, // free
  todaysSignals: true, // free
  backtest: true, // free
  walkForward: true, // free
  paperTrading: true, // free
  ruleBuilder: true, // free
  gttTriggers: true, // free
  basketBuy: true, // free
  // Flagged for a future paid tier — visible in the UI as "Plus / Pro" labels,
  // never blocking anything today.
  realtimeAlerts: false,
  advancedScreens: false,
  multiYearBacktest: false,
} as const;

export function tierLabel(t: Tier): string {
  return t === "free" ? "Free" : t === "plus" ? "Plus" : "Pro";
}
