/**
 * IndiaInvest watchlists, monitoring and alerts (Phase 3).
 *
 * Multiple watchlists, browser-stored (localStorage, like the paper
 * account). Monitoring runs on every data refresh: each enabled alert
 * rule is checked against the freshly loaded live prices and scores.
 * Alerts are in-app only — nothing outbound, no email/SMS/push.
 *
 * Firing rule: a rule fires once when its condition first becomes
 * true. While the condition stays true it does not re-fire. When the
 * condition clears, the fired record is dropped, so the rule can fire
 * again the next time it trips. "Score drop" rules capture the score
 * at creation as their baseline and fire when the score falls that
 * many points below it.
 */
import type { Stock } from "./types";

export interface Watchlist {
  id: string;
  name: string;
  symbols: string[];
  created: string; // YYYY-MM-DD
}

export type AlertKind =
  | "priceAbove"
  | "priceBelow"
  | "scoreAbove"
  | "scoreBelow"
  | "scoreDrop"
  | "rsiAbove"
  | "rsiBelow";

export interface AlertRule {
  id: string;
  symbol: string;
  kind: AlertKind;
  /** Threshold: a price (₹), a score (0–100), an RSI (0–100), or — for
   *  scoreDrop — how many points below the baseline fires the alert. */
  threshold: number;
  /** Score at rule creation, for scoreDrop rules only. */
  baseline?: number;
  created: string; // YYYY-MM-DD
  enabled: boolean;
}

export interface FiredAlert {
  id: string;
  ruleId: string;
  symbol: string;
  kind: AlertKind;
  threshold: number;
  /** The live value that tripped the rule. */
  value: number;
  firedAt: string; // ISO timestamp
  read: boolean;
}

export const WATCHLISTS_KEY = "indiainvest-watchlists";
export const ALERT_RULES_KEY = "indiainvest-alert-rules";
export const FIRED_ALERTS_KEY = "indiainvest-fired-alerts";

function loadJson<T>(key: string): T[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const arr = JSON.parse(raw) as T[];
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

function saveJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full or unavailable — state stays in memory this session */
  }
}

export function loadWatchlists(): Watchlist[] {
  return loadJson<Watchlist>(WATCHLISTS_KEY).filter((w) => w && typeof w.name === "string" && Array.isArray(w.symbols));
}

export function saveWatchlists(watchlists: Watchlist[]): void {
  saveJson(WATCHLISTS_KEY, watchlists);
}

export function loadAlertRules(): AlertRule[] {
  return loadJson<AlertRule>(ALERT_RULES_KEY).filter((r) => r && typeof r.symbol === "string" && typeof r.kind === "string");
}

export function saveAlertRules(rules: AlertRule[]): void {
  saveJson(ALERT_RULES_KEY, rules);
}

export function loadFiredAlerts(): FiredAlert[] {
  return loadJson<FiredAlert>(FIRED_ALERTS_KEY).filter((f) => f && typeof f.ruleId === "string");
}

export function saveFiredAlerts(fired: FiredAlert[]): void {
  saveJson(FIRED_ALERTS_KEY, fired);
}

/** The current value an alert rule watches, from the live stock data. */
export function ruleValue(rule: AlertRule, stock: Stock | null): number | null {
  if (!stock) return null;
  switch (rule.kind) {
    case "priceAbove":
    case "priceBelow":
      return stock.price;
    case "scoreAbove":
    case "scoreBelow":
    case "scoreDrop":
      return stock.score;
    case "rsiAbove":
    case "rsiBelow":
      return stock.rsi;
    default:
      return null;
  }
}

/** Does the rule's condition hold right now? Returns the live value too. */
export function checkRule(rule: AlertRule, stock: Stock | null): { hit: boolean; value: number | null } {
  const value = ruleValue(rule, stock);
  if (value == null || stock?.sample) return { hit: false, value };
  switch (rule.kind) {
    case "priceAbove":
    case "scoreAbove":
    case "rsiAbove":
      return { hit: value >= rule.threshold, value };
    case "priceBelow":
    case "scoreBelow":
    case "rsiBelow":
      return { hit: value <= rule.threshold, value };
    case "scoreDrop":
      return { hit: rule.baseline != null && value <= rule.baseline - rule.threshold, value };
    default:
      return { hit: false, value };
  }
}

/**
 * Evaluate every enabled rule against the freshly loaded stocks.
 * Returns the new fired list: new firings appended, cleared rules'
 * fired records dropped, everything else kept (read state intact).
 * Pure — the caller persists the result.
 */
export function evaluateAlerts(
  rules: AlertRule[],
  stocks: Stock[],
  fired: FiredAlert[],
): { fired: FiredAlert[]; newlyFired: FiredAlert[] } {
  const stockMap = new Map(stocks.map((s) => [s.symbol, s]));
  const newlyFired: FiredAlert[] = [];
  // Rules whose condition currently holds.
  const holding = new Set<string>();
  for (const rule of rules) {
    if (!rule.enabled) continue;
    const stock = stockMap.get(rule.symbol) ?? null;
    const { hit, value } = checkRule(rule, stock);
    if (!hit || value == null) continue;
    holding.add(rule.id);
    if (fired.some((f) => f.ruleId === rule.id)) continue;
    const fa: FiredAlert = {
      id: `fa-${Date.now()}-${rule.id}`,
      ruleId: rule.id,
      symbol: rule.symbol,
      kind: rule.kind,
      threshold: rule.threshold,
      value,
      firedAt: new Date().toISOString(),
      read: false,
    };
    newlyFired.push(fa);
  }
  // Drop fired records for rules that no longer hold (or are disabled /
  // deleted) so they can fire again next time they trip.
  const kept = fired.filter((f) => holding.has(f.ruleId));
  return { fired: [...kept, ...newlyFired], newlyFired };
}

/** Plain-language description of a rule, with its numbers. */
export function describeRule(rule: AlertRule): string {
  switch (rule.kind) {
    case "priceAbove":
      return `${rule.symbol} rises to ₹${rule.threshold.toLocaleString("en-IN")} or above`;
    case "priceBelow":
      return `${rule.symbol} falls to ₹${rule.threshold.toLocaleString("en-IN")} or below`;
    case "scoreAbove":
      return `${rule.symbol} score reaches ${rule.threshold} or above`;
    case "scoreBelow":
      return `${rule.symbol} score falls to ${rule.threshold} or below`;
    case "scoreDrop":
      return `${rule.symbol} score falls ${rule.threshold} points below ${rule.baseline ?? "its level when the alert was set"}`;
    case "rsiAbove":
      return `${rule.symbol} RSI rises to ${rule.threshold} or above`;
    case "rsiBelow":
      return `${rule.symbol} RSI falls to ${rule.threshold} or below`;
    default:
      return rule.symbol;
  }
}

/** Plain-language description of a fired alert, with the live value. */
export function describeFired(f: FiredAlert): string {
  const valueText = f.kind.startsWith("price") ? `₹${f.value.toLocaleString("en-IN")}` : String(f.value);
  switch (f.kind) {
    case "priceAbove":
      return `${f.symbol} rose to ${valueText} (alert at ₹${f.threshold.toLocaleString("en-IN")})`;
    case "priceBelow":
      return `${f.symbol} fell to ${valueText} (alert at ₹${f.threshold.toLocaleString("en-IN")})`;
    case "scoreAbove":
      return `${f.symbol} score reached ${valueText} (alert at ${f.threshold})`;
    case "scoreBelow":
      return `${f.symbol} score fell to ${valueText} (alert at ${f.threshold})`;
    case "scoreDrop":
      return `${f.symbol} score dropped to ${valueText} (${f.threshold} points below its level when the alert was set)`;
    case "rsiAbove":
      return `${f.symbol} RSI rose to ${valueText} (alert at ${f.threshold})`;
    case "rsiBelow":
      return `${f.symbol} RSI fell to ${valueText} (alert at ${f.threshold})`;
    default:
      return f.symbol;
  }
}
