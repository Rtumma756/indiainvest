#!/usr/bin/env node
/**
 * Auri intent-routing + confirmation-gate tests (Dec 12, 2026).
 * Run: node scripts/auri-intent.test.mjs
 * Imports the real lib/auri-intent.ts (Node type-stripping) — no copies.
 */
import { readFileSync } from "node:fs";
import { parseIntent, requiresConfirmation, parseSip, sipFutureValue, AURI_PILLS } from "../lib/auri-intent.ts";

const UNIVERSE = [
  { symbol: "RELIANCE", name: "Reliance Industries", sector: "Energy", group: "NIFTY 50" },
  { symbol: "TCS", name: "Tata Consultancy Services", sector: "IT", group: "NIFTY 50" },
  { symbol: "INFY", name: "Infosys", sector: "IT", group: "NIFTY 50" },
  { symbol: "HDFCBANK", name: "HDFC Bank", sector: "Banks", group: "NIFTY 50" },
  { symbol: "SBIN", name: "State Bank of India", sector: "Banks", group: "NIFTY 50" },
];

let pass = 0, fail = 0;
const check = (name, cond, detail = "") => {
  if (cond) { pass++; console.log(`PASS ${name}`); }
  else { fail++; console.log(`FAIL ${name} ${detail}`); }
};
const intent = (q) => parseIntent(q, UNIVERSE);

// Landing pills route somewhere real, never unknown.
for (const pill of AURI_PILLS) {
  const i = intent(pill.query);
  check(`pill:${pill.label}`, i.kind !== "unknown" && (i.view !== null || i.kind === "sip"), JSON.stringify(i));
}
check("pill-labels-exact",
  AURI_PILLS.map((p) => p.label).join("|") === "Market intelligence|Research|Portfolio|Financial insights");

// Market / research / compare / portfolio / screener routing.
check("market", intent("How is the market today?").view === "dashboard");
check("market-nifty", intent("Nifty and Sensex today").kind === "market");
check("research-symbol", (() => { const i = intent("Research RELIANCE"); return i.kind === "research" && i.symbols[0] === "RELIANCE"; })());
// QA M1: research (named, bare, and the pill) opens the symbol card
// first — research view, symbol pre-selected, never the dashboard.
check("research-view-symbol-card", intent("Research RELIANCE").view === "research");
check("research-pill-view", (() => { const i = intent("Research a stock"); return i.kind === "research" && i.view === "research"; })());
check("bare-symbol-view", intent("TCS").view === "research");
check("results-symbol-preselect", (() => { const i = intent("TCS quarterly results"); return i.view === "results" && i.symbols[0] === "TCS"; })());
check("research-name", intent("Analyse Infosys").symbols[0] === "INFY");
check("bare-symbol", intent("TCS").kind === "research");
check("compare-vs", (() => { const i = intent("Compare RELIANCE vs TCS"); return i.kind === "compare" && i.view === "compare" && i.symbols.join() === "RELIANCE,TCS"; })());
check("compare-names", intent("Infosys versus TCS").symbols.join() === "INFY,TCS");
check("portfolio", intent("Show my portfolio").view === "paper");
check("portfolio-health", intent("portfolio health").view === "phealth");
check("risk", intent("What is my portfolio risk?").view === "risk");
check("screener", intent("Screen momentum stocks").view === "screens");
check("sectors", intent("Which sectors are strong?").view === "sectors");
check("signals", intent("Today's signals").view === "signals");
check("watchlist-view", intent("Show my watchlist").view === "watchlists");
check("backtest-symbol", (() => { const i = intent("Backtest TCS"); return i.view === "backtest" && i.symbols[0] === "TCS"; })());
check("results-symbol", intent("TCS quarterly results").view === "results");
check("unknown-to-genie", intent("Tell me a story about Diwali").kind === "unknown");

// SIP parsing + math (hypothetical, user inputs only).
const sip = intent("SIP of 10000 per month for 15 years at 12%");
check("sip-kind", sip.kind === "sip" && sip.sip.mode === "sip");
check("sip-params", sip.sip.amount === 10000 && sip.sip.years === 15 && sip.sip.annualRatePct === 12, JSON.stringify(sip.sip));
check("sip-lakh", parseSip("lumpsum 5 lakh for 10 years").amount === 500000);
const fv = sipFutureValue({ mode: "sip", amount: 10000, years: 10, annualRatePct: 12 });
check("sip-math", fv.invested === 1200000 && fv.value > 2200000 && fv.value < 2400000, JSON.stringify(fv));
const lump = sipFutureValue({ mode: "lumpsum", amount: 100000, years: 10, annualRatePct: 12 });
check("lumpsum-math", Math.abs(lump.value - 310585) < 5, JSON.stringify(lump));
check("sip-zero-rate", sipFutureValue({ mode: "sip", amount: 1000, years: 1, annualRatePct: 0 }).value === 12000);

// Confirmation gate: every mutation flagged, nothing else is.
const buy = intent("Buy 10 shares of RELIANCE");
check("paper-buy", buy.kind === "paper-trade" && buy.side === "BUY" && buy.qty === 10 && buy.symbols[0] === "RELIANCE", JSON.stringify(buy));
check("paper-buy-gated", buy.needsConfirmation === true && requiresConfirmation(buy.kind));
const sell = intent("Sell TCS");
check("paper-sell-gated", sell.kind === "paper-trade" && sell.side === "SELL" && sell.needsConfirmation === true);
const buyAmt = intent("Paper buy ₹25000 of Infosys");
check("paper-buy-amount", buyAmt.kind === "paper-trade" && buyAmt.amount === 25000 && buyAmt.symbols[0] === "INFY", JSON.stringify(buyAmt));
const wl = intent("Add RELIANCE to my watchlist");
check("watchlist-add-gated", wl.kind === "watchlist-add" && wl.needsConfirmation === true && requiresConfirmation(wl.kind));
for (const q of ["How is the market today?", "Compare RELIANCE vs TCS", "Show my portfolio", "SIP 5000 for 5 years"]) {
  const i = intent(q);
  check(`not-gated:${q.slice(0, 24)}`, i.needsConfirmation === false && !requiresConfirmation(i.kind));
}

// Advice-seeking is a question, not a trade instruction: never the
// paper-trade confirmation card, never gated. A named stock opens
// research, an unnamed ask opens signals (never advice either way).
for (const q of [
  "Should I buy RELIANCE?",
  "Should I sell TCS now?",
  "Is RELIANCE a good buy?",
  "Is it a good time to buy Infosys?",
  "Recommend a stock to buy",
  "What stock should I buy?",
  "RELIANCE — buy or sell?",
  "Is TCS worth buying?",
]) {
  const i = intent(q);
  check(`advice-not-trade:${q.slice(0, 28)}`,
    i.kind === "advice" && i.needsConfirmation === false && !requiresConfirmation(i.kind) &&
    (i.view === "research" || i.view === "signals"), JSON.stringify(i));
}
check("advice-symbol-research", intent("Should I buy RELIANCE?").view === "research");
check("advice-unnamed-signals", intent("Recommend a stock").view === "signals");
// Bare imperatives stay gated paper trades, question mark or not.
check("imperative-still-trade", intent("Buy 10 shares of RELIANCE?").kind === "paper-trade");
check("imperative-paper-still-trade", intent("Paper buy ₹25000 of Infosys").kind === "paper-trade");

// Paper reset: a gated mutation, not a portfolio-view no-op.
const reset = intent("Reset my paper account");
check("paper-reset", reset.kind === "paper-reset" && reset.view === "paper", JSON.stringify(reset));
check("paper-reset-gated", reset.needsConfirmation === true && requiresConfirmation(reset.kind));
check("paper-reset-alt", intent("Clear my paper portfolio").kind === "paper-reset");
check("portfolio-not-reset", intent("Show my paper account").kind === "portfolio");

// Rankings/signals prompts keep their view and carry the named filter
// (the word "filter"/a sector name must not hijack to Screens/Sectors).
const rankBanks = intent("Filter rankings to Banks");
check("rankings-filter-sector", rankBanks.kind === "rankings" && rankBanks.view === "rankings" && rankBanks.sector === "Banks", JSON.stringify(rankBanks));
check("rankings-sector-alias", intent("Show rankings for banking stocks").sector === "Banks");
check("rankings-group", intent("Rankings for NIFTY Next 50").group === "NIFTY Next 50");
check("rankings-cap", intent("Filter rankings to large-cap").cap === "Large");
check("rankings-symbol-query", intent("Rankings filter RELIANCE").query === "RELIANCE");
check("rankings-no-filter", (() => { const i = intent("Show rankings"); return i.kind === "rankings" && !i.sector && !i.group && !i.cap; })());
// "with"/"filter" must not be read as the IT sector.
check("rankings-not-it-by-substring", !intent("Show rankings with filter").sector);
check("rankings-it-explicit", intent("Rankings for IT sector").sector === "IT");
check("rankings-it-bare", intent("Rankings for IT").sector === "IT");
check("rankings-information-technology", intent("Rankings for information technology").sector === "IT");
check("rankings-power-not-compare", intent("Rankings for Power").kind === "rankings" && intent("Rankings for Power").sector === "Power");
check("signals-power-not-compare", intent("Signals for Power").kind === "signals");
check("advice-tell-me-if", intent("Tell me if I should buy RELIANCE").kind === "advice");
check("advice-i-should", intent("I should buy RELIANCE").kind === "advice");
const sigPharma = intent("Filter signals to pharma with R:R at least 3");
check("signals-filter-sector-rr", sigPharma.kind === "signals" && sigPharma.view === "signals" && sigPharma.sector === "Pharma" && sigPharma.minRR === 3, JSON.stringify(sigPharma));
check("signals-minrr", intent("Signals with minimum risk reward 2").minRR === 2);
check("signals-plain", (() => { const i = intent("Today's signals"); return i.kind === "signals" && !i.sector && i.minRR === undefined; })());
// Generic screens/sectors prompts are unchanged.
check("screener-still-screens", intent("Filter stocks with momentum").view === "screens");
check("sectors-still-sectors", intent("Which sectors are strong?").view === "sectors");

// Shell wiring: advice/reset/filter intents are handled in page.tsx,
// and the Paper view reset uses the in-app confirm card (native
// window.confirm is auto-dismissed in embedded/test browsers, which
// made Reset a silent no-op).
const page = readFileSync(new URL("../app/app/page.tsx", import.meta.url), "utf8");
check("wiring-advice-branch", page.includes('intent.kind === "advice"') && page.includes("never investment advice. Showing"));
check("wiring-paper-reset-confirm", page.includes('intent.kind === "paper-reset"') && page.includes("setPaper(defaultPaper())"));
check("wiring-rankings-filter", page.includes("initialSector={rankingsFilter.sector}") && page.includes("useState(props.initialSector)"));
check("wiring-signals-filter", page.includes("initialSector={signalsFilter.sector}") && page.includes('id="signals-sector"'));
const paperView = page.slice(page.indexOf("function PaperView"));
check("wiring-reset-in-app-card", paperView.includes("setResetOpen(true)") && paperView.includes("<AuriConfirmCard") && !paperView.includes("window.confirm("));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
