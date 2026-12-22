export interface Bar {
  date: string; // YYYY-MM-DD
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface Stock {
  symbol: string; // NSE symbol, e.g. RELIANCE
  yahoo: string; // Yahoo ticker, e.g. RELIANCE.NS
  name: string;
  sector: string;
  group: "NIFTY 50" | "NIFTY Next 50" | "Midcap / Liquid";
  price: number;
  prevClose: number;
  changePct: number;
  volume: number;
  score: number;
  momentum: number;
  value: number;
  quality: number;
  sdSetup: number;
  demandLow: number;
  demandHigh: number;
  supplyLow: number;
  supplyHigh: number;
  zone: "demand" | "supply" | "mid";
  rsi: number;
  trend: "up" | "flat" | "down";
  sma20: number;
  sma50: number;
  sma200: number;
  atr: number;
  divYield: number;
  marketCapCr: number; // market cap in ₹ crore (approx, from quote when available)
  bars: number; // daily bars actually used
  dataAsOf: string;
  sample: boolean; // true when live data was unavailable and bundled sample is shown
}

export interface Signal {
  symbol: string;
  name: string;
  sector: string;
  price: number;
  score: number;
  scoreBreakdown: { momentum: number; value: number; quality: number; sdSetup: number };
  demandLow: number;
  demandHigh: number;
  supplyLow: number;
  supplyHigh: number;
  entry: number;
  stop: number;
  /** Near edge of the supply zone — an actual level, never derived from the minimum R:R. */
  target: number;
  /** (target − entry) / (entry − stop) from the actual levels; always stop < entry < target on a returned signal. */
  rr: number;
  linkage: "confirmed" | "armed" | "none";
  linkageNote: string;
  reason: string;
  caution: string;
  flags: string[];
  isNewToday: boolean;
}

export interface BacktestResult {
  strategy: string;
  symbol: string;
  barsUsed: number;
  windowLabel: string;
  totalReturnPct: number;
  maxDrawdownPct: number;
  winRatePct: number;
  trades: number;
  expectancyR: number;
  verdict: "pass" | "watch" | "fail";
  note: string;
}

export interface IndexQuote {
  symbol: string;
  name: string;
  price: number;
  changePct: number;
  asOf: string;
}

export interface PaperPosition {
  symbol: string;
  name: string;
  qty: number;
  avgPrice: number;
  buyDate: string;
}

export interface PaperTrade {
  id: string;
  date: string;
  symbol: string;
  name: string;
  side: "BUY" | "SELL";
  qty: number;
  price: number;
  value: number;
  note: string;
}

export interface GttTrigger {
  id: string;
  symbol: string;
  name: string;
  kind: "TARGET" | "STOP";
  triggerPrice: number;
  qty: number;
  created: string;
  status: "ARMED" | "FIRED";
  firedDate?: string;
}

export interface PaperState {
  cash: number;
  positions: PaperPosition[];
  journal: PaperTrade[];
  gtts: GttTrigger[];
  startCash: number;
}

export interface RuleCondition {
  id: string;
  field: "rsi" | "score" | "priceVsSma50" | "zone" | "changePct" | "divYield";
  op: "lt" | "gt" | "eq";
  value: string;
}

export interface SavedRule {
  id: string;
  name: string;
  conditions: RuleCondition[];
  created: string;
}
