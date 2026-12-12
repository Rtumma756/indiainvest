#!/usr/bin/env node
/**
 * Auri intent-routing + confirmation-gate tests (Dec 12, 2026).
 * Run: node scripts/auri-intent.test.mjs
 * Imports the real lib/auri-intent.ts (Node type-stripping) — no copies.
 */
import { parseIntent, requiresConfirmation, parseSip, sipFutureValue, AURI_PILLS } from "../lib/auri-intent.ts";

const UNIVERSE = [
  { symbol: "RELIANCE", name: "Reliance Industries" },
  { symbol: "TCS", name: "Tata Consultancy Services" },
  { symbol: "INFY", name: "Infosys" },
  { symbol: "HDFCBANK", name: "HDFC Bank" },
  { symbol: "SBIN", name: "State Bank of India" },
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

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
