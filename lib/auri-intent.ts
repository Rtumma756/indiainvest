/**
 * Auri conversational intent routing (Dec 12, 2026 mascot-first shell).
 *
 * Pure, dependency-free parsing: a typed/spoken query becomes one intent
 * that the shell maps onto the EXISTING views/state in app/app/page.tsx.
 * No numbers are invented here — SIP math is a labelled hypothetical
 * calculation on user-supplied inputs, everything else routes to real
 * app data. Mutating intents (paper trade, watchlist add, paper reset)
 * are flagged `needsConfirmation` and must never execute without the
 * explicit confirmation card (see requiresConfirmation +
 * scripts/auri-intent.test.mjs). Advice-seeking prompts ("should I buy
 * X?") are NOT trade instructions: they route to research/signals with
 * the never-advice label, never to the paper-trade confirmation card.
 */

export type AuriView =
  | "dashboard" | "signals" | "rankings" | "compare" | "sectors" | "screens"
  | "backtest" | "paper" | "rules" | "learn" | "health" | "risk" | "thesis"
  | "watchlists" | "research" | "phealth" | "results";

export type AuriIntentKind =
  | "market" | "research" | "compare" | "portfolio" | "risk" | "screener"
  | "sip" | "paper-trade" | "watchlist-add" | "watchlist" | "signals"
  | "sectors" | "backtest" | "results" | "health" | "thesis" | "rules"
  | "learn" | "rankings" | "advice" | "paper-reset" | "unknown";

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
  /** Rankings/signals filter parsed from the prompt, when named. */
  sector?: string;
  group?: string;
  cap?: "Large" | "Mid" | "Small";
  query?: string;
  minRR?: number;
  needsConfirmation: boolean;
  prompt: string;
}

export interface UniverseLike { symbol: string; name: string; sector?: string; group?: string }

/** Mutations always confirm first — the single gate the shell checks. */
export function requiresConfirmation(kind: AuriIntentKind): boolean {
  return kind === "paper-trade" || kind === "watchlist-add" || kind === "paper-reset";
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

/** Advice-seeking, not an instruction: "should I buy X?", "is X a good
 *  buy?", "recommend a stock". A bare imperative ("Buy 10 shares of X",
 *  even with a "?") is a paper-trade instruction and must not match. */
function isAdviceSeeking(q: string): boolean {
  return (
    /\bshould (?:i|we)\b[^?.]{0,48}\b(?:buy|sell|invest|exit|hold|purchase|enter)\b/.test(q) ||
    /\b(?:buy|sell|invest in|exit|hold)\b[^?.]{0,48}\bshould (?:i|we)\b/.test(q) ||
    /\b(?:recommend|recommendation|suggest|suggestion|advise|advice)\b/.test(q) ||
    /\bis\b[^?.]{0,48}\b(?:good|worth)\b[^?.]{0,24}\b(?:buy|sell|investment|invest|stock|share)\b/.test(q) ||
    /\bgood time to (?:buy|sell|invest)\b/.test(q) ||
    /\bworth (?:buying|selling|investing)\b/.test(q) ||
    /\b(?:buy|sell|hold) or (?:buy|sell|hold)\b/.test(q) ||
    /\bwhich (?:stock|share|one)\b[^?.]{0,36}\b(?:buy|invest|pick|choose)\b/.test(q) ||
    /\bbest (?:stock|share)s? to (?:buy|invest)\b/.test(q) ||
    /\bdo you think\b[^?.]{0,48}\b(?:buy|sell|invest)\b/.test(q) ||
    /\b(?:tell me if|whether|if)\b[^?.]{0,32}\b(?:should (?:i|we)|(?:i|we) should)\b/.test(q) ||
    /^\s*i should (?:buy|sell|invest|exit|hold)\b/.test(q)
  );
}

const SECTOR_ALIASES: [RegExp, string][] = [
  [/\bbank(?:s|ing)?\b/, "Banks"],
  [/\bpharma(?:ceuticals?)?\b/, "Pharma"],
  [/\binformation technology\b/, "IT"],
  [/\bauto(?:mobile)?s?\b/, "Auto"],
  [/\bfmcg\b/, "FMCG"],
  [/\bcapital goods\b/, "Capital Goods"],
  [/\bconsumer durables?\b/, "Consumer Durables"],
  [/\bcement\b/, "Cement"],
  [/\bchemicals?\b/, "Chemicals"],
  [/\bdefen[cs]e\b/, "Defence"],
  [/\benergy\b/, "Energy"],
  [/\bfinancial services\b/, "Financial Services"],
  [/\bhealth ?care\b/, "Healthcare"],
  [/\binfrastructure\b|\binfra\b/, "Infrastructure"],
  [/\bmedia\b/, "Media"],
  [/\bmetals?(?: & mining| and mining)?\b|\bmining\b/, "Metals & Mining"],
  [/\boil (?:&|and) gas\b/, "Oil & Gas"],
  [/\bpower\b/, "Power"],
  [/\brailways?\b/, "Railways"],
  [/\brealty\b|\breal estate\b/, "Realty"],
  [/\btelecom\b/, "Telecom"],
  [/\bairlines?\b|\baviation\b/, "Airlines"],
];

/** Sector named in a rankings/signals prompt ("rankings for Banks",
 *  "filter signals to pharma"), canonicalised to the universe label. */
function parseSector(q: string, universe: UniverseLike[]): string | undefined {
  const known = new Set(universe.map((u) => u.sector).filter(Boolean) as string[]);
  for (const s of known) {
    // Word-boundary match: a bare substring would read the sector "IT"
    // into "with"/"filter" and filter every prompt to IT stocks.
    const re = new RegExp(`\\b${s.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`);
    if (s !== "IT" && re.test(q)) return s;
  }
  for (const [re, sector] of SECTOR_ALIASES) {
    // Bare "it" is a pronoun, not the IT sector — only the spelled-out
    // form (handled above) or an explicit "IT sector/stocks" counts.
    if (sector === "IT" && !(/\binformation technology\b/.test(q) || /\bit (?:sector|stocks?|shares?)\b/.test(q) || /\bfor it\s*[?.]?\s*$/.test(q))) continue;
    if (re.test(q)) return sector;
  }
  if (/\bit (?:sector|stocks?|shares?)\b/.test(q) || /\bfor it\s*[?.]?\s*$/.test(q)) return "IT";
  return undefined;
}

function parseGroup(q: string): string | undefined {
  if (/\bnifty next 50\b/.test(q)) return "NIFTY Next 50";
  if (/\bnifty 50\b/.test(q)) return "NIFTY 50";
  if (/\bmidcap\b/.test(q)) return "Midcap / Liquid";
  return undefined;
}

function parseCap(q: string): AuriIntent["cap"] {
  if (/\blarge[-\s]?cap\b/.test(q)) return "Large";
  if (/\bsmall[-\s]?cap\b/.test(q)) return "Small";
  if (/\bmid[-\s]?cap\b/.test(q)) return "Mid";
  return undefined;
}

/** Minimum R:R named in a signals prompt ("signals with R:R at least 3"). */
function parseMinRR(q: string): number | undefined {
  const m =
    q.match(/(?:r\s*:\s*r|\brr\b|risk[\s-]*reward|reward[\s-]*risk)\D{0,16}?(\d+(?:\.\d+)?)/) ||
    q.match(/\bat least\s+(\d+(?:\.\d+)?)\s*(?::\s*1\b|risk|reward)/);
  if (!m) return undefined;
  const n = parseFloat(m[1]);
  return isFinite(n) && n > 0 ? Math.min(10, Math.max(0.5, n)) : undefined;
}

export function parseIntent(rawQuery: string, universe: UniverseLike[]): AuriIntent {
  const prompt = rawQuery.trim();
  const q = prompt.toLowerCase();
  const symbols = findSymbols(prompt, universe);
  const base = { symbols, needsConfirmation: false, prompt };

  // Advice-seeking first: "Should I buy RELIANCE?" contains a trade
  // verb + symbol but is a question, not an instruction — it must
  // never open the paper-trade confirmation card. Signals/research
  // only, never advice: a named stock opens its research card, an
  // unnamed ask opens today's signals.
  if (isAdviceSeeking(q)) {
    return { ...base, kind: "advice", view: symbols.length ? "research" : "signals" };
  }
  // Paper reset (mutating — confirmation gate). Before the portfolio
  // route, which used to swallow "reset my paper account" and show
  // the account unchanged (a no-op).
  if (/\b(?:reset|clear|wipe|start over)\b/.test(q) && /\b(?:paper|portfolio)\b/.test(q)) {
    return { ...base, kind: "paper-reset", view: "paper", needsConfirmation: true };
  }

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
  // Explicit rankings/signals BEFORE the screener/sector routes: the
  // word "filter" (or a sector name) in "filter rankings to Banks" /
  // "signals for pharma" used to hijack the prompt to Screens/Sectors
  // and the named filter was never applied. The parsed filter rides
  // on the intent and the shell applies it to the real view.
  if (/ranking|ranked|best stocks|top ranked/.test(q)) {
    return {
      ...base, kind: "rankings", view: "rankings",
      sector: parseSector(q, universe), group: parseGroup(q), cap: parseCap(q),
      query: symbols[0],
    };
  }
  if (/signal|opportunit|top (?:picks|stocks|20)|buy (?:ideas|signals)/.test(q)) {
    return {
      ...base, kind: "signals", view: "signals",
      sector: parseSector(q, universe), minRR: parseMinRR(q),
    };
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
