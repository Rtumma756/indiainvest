/**
 * Auri conversational intent routing (Dec 12, 2026 mascot-first shell).
 *
 * Pure, dependency-free parsing: a typed/spoken query becomes one intent
 * that the shell maps onto the EXISTING views/state in app/app/page.tsx.
 * No numbers are invented here — SIP math is a labelled hypothetical
 * calculation on user-supplied inputs, everything else routes to real
 * app data. Mutating intents (paper trade, watchlist add) are flagged
 * `needsConfirmation` and must never execute without the explicit
 * confirmation card (see requiresConfirmation + scripts/auri-intent.test.mjs).
 */

export type AuriView =
  | "dashboard" | "signals" | "rankings" | "compare" | "sectors" | "screens"
  | "backtest" | "paper" | "rules" | "learn" | "health" | "risk" | "thesis"
  | "watchlists" | "research" | "phealth" | "results";

export type AuriIntentKind =
  | "market" | "research" | "compare" | "portfolio" | "risk" | "screener"
  | "sip" | "paper-trade" | "watchlist-add" | "watchlist" | "signals"
  | "sectors" | "backtest" | "results" | "health" | "thesis" | "rules"
  | "learn" | "rankings" | "unknown";

export interface SipParams {
  mode: "sip" | "lumpsum";
  amount: number; // monthly SIP amount, or one-time lumpsum (₹)
  years: number;
  annualRatePct: number; // assumed return — always labelled hypothetical
}

export interface AuriIntent {
  kind: AuriIntentKind;
  /** Existing app view to show as a dynamic card (null = card-only / Genie). */
  view: AuriView | null;
  symbols: string[];
  side?: "BUY" | "SELL";
  qty?: number;
  amount?: number;
  sip?: SipParams;
  needsConfirmation: boolean;
  prompt: string;
}

export interface UniverseLike { symbol: string; name: string }

/** Mutations always confirm first — the single gate the shell checks. */
export function requiresConfirmation(kind: AuriIntentKind): boolean {
  return kind === "paper-trade" || kind === "watchlist-add";
}

const ALIASES: Record<string, string> = {
  reliance: "RELIANCE", tcs: "TCS", infosys: "INFY", infy: "INFY",
  hdfc: "HDFCBANK", "hdfc bank": "HDFCBANK", icici: "ICICIBANK",
  sbi: "SBIN", "state bank": "SBIN", tata: "TATAMOTORS",
  "tata motors": "TATAMOTORS", "tata steel": "TATASTEEL",
  wipro: "WIPRO", hcl: "HCLTECH", "bajaj finance": "BAJFINANCE",
  maruti: "MARUTI", titan: "TITAN", nestle: "NESTLEIND",
  "asian paints": "ASIANPAINT", ultratech: "ULTRACEMCO",
  adani: "ADANIENT", "adani ports": "ADANIPORTS", ntpc: "NTPC",
  powergrid: "POWERGRID", ongc: "ONGC", coal: "COALINDIA",
  "coal india": "COALINDIA", sunpharma: "SUNPHARMA", "sun pharma": "SUNPHARMA",
  drreddy: "DRREDdY".toUpperCase(), "dr reddy": "DRREDDY",
  kotak: "KOTAKBANK", axis: "AXISBANK", "axis bank": "AXISBANK",
  "larsen": "LT", "l&t": "LT", itc: "ITC", hul: "HINDUNILVR",
  "hindustan unilever": "HINDUNILVR", bharti: "BHARTIARTL", airtel: "BHARTIARTL",
  zomato: "ZOMATO", eternal: "ETERNAL", paytm: "PAYTM", nykaa: "NYKAA",
};

function findSymbols(query: string, universe: UniverseLike[]): string[] {
  const q = ` ${query.toLowerCase().replace(/[^a-z0-9&.\s-]/g, " ")} `;
  const found: { sym: string; at: number }[] = [];
  const known = new Set(universe.map((u) => u.symbol.toUpperCase()));
  // Exact ticker tokens first (case-insensitive, .NS/.BO stripped).
  const tokens = query.toUpperCase().split(/[^A-Z0-9&-]+/).filter(Boolean);
  tokens.forEach((tok) => {
    const sym = tok.replace(/\.(NS|BO)$/, "");
    if (known.has(sym) && !found.some((f) => f.sym === sym)) {
      found.push({ sym, at: q.indexOf(sym.toLowerCase()) });
    }
  });
  // Company-name / alias mentions, in order of appearance.
  const nameHits: { sym: string; at: number }[] = [];
  for (const [alias, sym] of Object.entries(ALIASES)) {
    if (!known.has(sym)) continue;
    const at = q.indexOf(` ${alias} `) >= 0 ? q.indexOf(` ${alias} `) : q.indexOf(` ${alias}s `);
    if (at >= 0 && !found.some((f) => f.sym === sym)) nameHits.push({ sym, at });
  }
  for (const u of universe) {
    const first = u.name.toLowerCase().split(/[\s(]/)[0];
    if (first.length < 4) continue;
    const at = q.indexOf(` ${first} `);
    if (at >= 0 && !found.some((f) => f.sym === u.symbol) && !nameHits.some((f) => f.sym === u.symbol)) {
      nameHits.push({ sym: u.symbol, at });
    }
  }
  return [...found, ...nameHits].sort((a, b) => a.at - b.at).map((f) => f.sym);
}

function parseAmount(query: string): number | undefined {
  const m = query.toLowerCase().match(/(?:₹|rs\.?|inr)?\s*([\d][\d,]*\.?\d*)\s*(lakh|lac|l|crore|cr|k|thousand)?\b/);
  if (!m) return undefined;
  let n = parseFloat(m[1].replace(/,/g, ""));
  if (!isFinite(n) || n <= 0) return undefined;
  const unit = m[2];
  if (unit === "lakh" || unit === "lac" || unit === "l") n *= 100000;
  else if (unit === "crore" || unit === "cr") n *= 10000000;
  else if (unit === "k" || unit === "thousand") n *= 1000;
  return n;
}

export function parseSip(query: string): SipParams {
  const q = query.toLowerCase();
  const mode = /lump\s?sum|one[-\s]?time/.test(q) ? "lumpsum" : "sip";
  const amount = parseAmount(q) ?? (mode === "sip" ? 10000 : 100000);
  const yearsM = q.match(/(\d+(?:\.\d+)?)\s*(?:years?|yrs?|y\b)/);
  const years = yearsM ? Math.min(40, Math.max(1, parseFloat(yearsM[1]))) : 10;
  const rateM = q.match(/(\d+(?:\.\d+)?)\s*%/);
  const annualRatePct = rateM ? Math.min(30, Math.max(0, parseFloat(rateM[1]))) : 12;
  return { mode, amount, years, annualRatePct };
}

/** Hypothetical future value — labelled as such wherever shown. */
export function sipFutureValue(p: SipParams): { invested: number; value: number; gain: number } {
  const r = p.annualRatePct / 100;
  if (p.mode === "lumpsum") {
    const value = p.amount * Math.pow(1 + r, p.years);
    return { invested: p.amount, value, gain: value - p.amount };
  }
  const months = Math.round(p.years * 12);
  const i = r / 12;
  const value = i === 0 ? p.amount * months : p.amount * ((Math.pow(1 + i, months) - 1) / i) * (1 + i);
  const invested = p.amount * months;
  return { invested, value, gain: value - invested };
}

export function parseIntent(rawQuery: string, universe: UniverseLike[]): AuriIntent {
  const prompt = rawQuery.trim();
  const q = prompt.toLowerCase();
  const symbols = findSymbols(prompt, universe);
  const base = { symbols, needsConfirmation: false, prompt };

  // Paper trade (mutating — confirmation gate).
  const tradeM = q.match(/\b(buy|sell|purchase|exit)\b/);
  if (tradeM && (symbols.length || /\bpaper\b/.test(q))) {
    const side = tradeM[1] === "sell" || tradeM[1] === "exit" ? "SELL" : "BUY";
    const qtyM = q.match(/(\d+(?:\.\d+)?)\s*(?:shares?|qty|quantity|units?)\b/) || q.match(/\b(?:buy|sell|purchase)\s+(\d+(?:\.\d+)?)\b/);
    const amount = /₹|rs\.?|worth|amount/.test(q) ? parseAmount(q) : undefined;
    return {
      ...base, kind: "paper-trade", view: "paper", side,
      qty: qtyM ? parseFloat(qtyM[1]) : undefined,
      amount: qtyM ? undefined : amount,
      needsConfirmation: true,
    };
  }
  // Watchlist add (mutating — confirmation gate).
  if (/\b(add|watch|track)\b/.test(q) && /watchlist|watch list/.test(q) && symbols.length) {
    return { ...base, kind: "watchlist-add", view: "watchlists", needsConfirmation: true };
  }
  if (/watchlist|watch list/.test(q)) return { ...base, kind: "watchlist", view: "watchlists" };

  // SIP / lumpsum simulator card.
  if (/\bsip\b|systematic investment|lump\s?sum|monthly invest|invest .*per month/.test(q)) {
    return { ...base, kind: "sip", view: null, sip: parseSip(prompt) };
  }
  // Comparison.
  if (/\bcompare\b|\bvs\.?\b|\bversus\b/.test(q) || symbols.length >= 2) {
    if (symbols.length >= 2) return { ...base, kind: "compare", view: "compare" };
    if (/\bcompare\b/.test(q)) return { ...base, kind: "compare", view: "compare" };
  }
  if (/backtest|walk[-\s]?forward/.test(q)) return { ...base, kind: "backtest", view: "backtest" };
  if (/results?|quarterly|earnings|q[1-4]\b/.test(q) && (symbols.length || /results?/.test(q))) {
    return { ...base, kind: "results", view: "results" };
  }
  if (/company health|health (?:of|check|score)/.test(q)) return { ...base, kind: "health", view: "health" };
  if (/portfolio health/.test(q)) return { ...base, kind: "portfolio", view: "phealth" };
  if (/risk/.test(q) && /portfolio|my|exposure|concentration/.test(q)) return { ...base, kind: "risk", view: "risk" };
  if (/portfolio|my holdings|paper (?:account|trading|portfolio)|holdings/.test(q)) {
    return { ...base, kind: "portfolio", view: "paper" };
  }
  if (/screener|screen|filter|stocks? (?:with|under|above|below)|momentum stocks|value stocks|dividend stocks/.test(q)) {
    return { ...base, kind: "screener", view: "screens" };
  }
  if (/sector/.test(q)) return { ...base, kind: "sectors", view: "sectors" };
  if (/signal|opportunit|top (?:picks|stocks|20)|buy (?:ideas|signals)/.test(q)) {
    return { ...base, kind: "signals", view: "signals" };
  }
  if (/ranking|ranked|best stocks|top ranked/.test(q)) return { ...base, kind: "rankings", view: "rankings" };
  if (/thesis|theses/.test(q)) return { ...base, kind: "thesis", view: "thesis" };
  if (/alert|rules?/.test(q)) return { ...base, kind: "rules", view: "rules" };
  if (/learn|explain|what is|how does|methodology|glossary/.test(q) && !symbols.length) {
    return { ...base, kind: "learn", view: "learn" };
  }
  if (/market|nifty|sensex|bank nifty|indices|index|regime|today|pre[-\s]?market/.test(q) && !symbols.length) {
    return { ...base, kind: "market", view: "dashboard" };
  }
  if (/financial insights|insights/.test(q)) return { ...base, kind: "signals", view: "signals" };
  if (/research|analyse|analyze|analysis|fundamental/.test(q)) {
    // Symbol card FIRST (QA M1): research lands on the research view
    // with the named symbol pre-selected and its stock-analysis card
    // at the top — never the market dashboard with the card buried
    // in a modal over it. No symbol (the Research pill) still opens
    // that card, pre-selected on the current/default symbol.
    return { ...base, kind: "research", view: "research" };
  }
  // Bare symbol / company mention → that stock's analysis card first.
  if (symbols.length === 1) return { ...base, kind: "research", view: "research" };
  if (/market intelligence/.test(q)) return { ...base, kind: "market", view: "dashboard" };
  return { ...base, kind: "unknown", view: null };
}

/** The four landing pills → intents (exact labels from the mockup). */
export const AURI_PILLS: { label: string; query: string }[] = [
  { label: "Market intelligence", query: "Market intelligence — how is the market today?" },
  { label: "Research", query: "Research a stock" },
  { label: "Portfolio", query: "Show my portfolio" },
  { label: "Financial insights", query: "Financial insights — today's signals" },
];
