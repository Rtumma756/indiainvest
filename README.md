# IndiaInvest — Indian Stock Analysis & Flags (Paper Trading)

Free Indian stock-analysis tool for **NSE and BSE stocks exclusively** — no US or
Canadian stocks anywhere in it. Signals, supply & demand, sector linkage,
backtesting, and paper trading in ₹.

**A facilitator tool, never investment advice.** Everything is signals /
screening results / hypothetical backtests, paper-only. No broker is
connected, no live order is ever placed, nothing auto-executes.

## What it does

- **Universe:** 200 NSE stocks — NIFTY 50 (49 names; Tata Motors left out
  after its Oct 2025 demerger until the new Yahoo symbol is confirmed) +
  NIFTY Next 50 + liquid midcaps. Baskets are indicative as of Nov 2026;
  NSE rebalances periodically.
- **Top 20 buy signals** and **Today's Buy Signals** — price, score
  breakdown, demand zone, entry, stop, target, risk:reward (min 2.5
  default, adjustable), reason, and sector/index linkage (e.g. a bank
  stock's flag factors in NIFTY Bank). Every flag shows its rule basis.
- **Today's Market Summary** — a daily, rule-based summary of today's
  screening data (breadth, sectors, top signals, watch items, market
  news). No AI writes it; informational only, not advice.
- **Ranked list** — all 200 stocks by composite score (momentum / value /
  quality / S&D setup), sortable, sector + basket filters, search.
- **Screens & flags** — momentum, value (price-based proxy), mean
  reversion, breakout, plus per-stock flags: oversold bounce, overbought,
  dividend, high volatility, low liquidity, downtrend.
- **Backtest + auto-tune** — runs on real 2-year daily bars from Yahoo
  Finance, with walk-forward (tune on first half, test on the unseen
  second half) and overfit flagging. Results are labelled hypothetical.
- **Paper trading** — virtual ₹10,00,000, paper buys/sells, holdings,
  trade journal, GTT-style triggers (target + stop, checked on refresh),
  basket paper-buy, and a no-code rule builder (Zerodha Streak-style).
  P&L view with Indian tax estimates (STCG 20%, LTCG 12.5% above
  ₹1.25 lakh/year, STT 0.1% delivery, +4% cess) labelled informational only.
- **Indian market context** — INR throughout (₹ lakh/crore), market hours
  IST 9:15–15:30, NSE 2026 holiday calendar, sector breakdowns, NIFTY 50 /
  Sensex / NIFTY Bank / NIFTY IT quotes.
- **Languages** — English, తెలుగు (Telugu), ગુજરાતી (Gujarati) toggle in
  the header, persisted in localStorage. UI chrome is translated from
  client-side dictionaries (no translation API); tickers, names and numbers
  stay as-is.
- **Data** — Yahoo Finance (free public source, no key), fetched
  server-side with caching and retry. The v7 quote endpoint now needs an
  authenticated session (401), so P/E, dividend yield and market cap are
  not available from this feed — the value score is a price-based proxy
  and the UI says so. Data depth (daily bars actually served) is stated
  in the UI; if the feed fails, a clearly-labelled sample fallback is
  shown instead of fake live data.

## Compliance

- Prominent disclaimer on every strategy/signal/portfolio page:
  informational/educational only, not investment advice; past performance
  and backtests do not guarantee future results.
- No personalised recommendation anywhere; no "you should buy/sell/hold".
- Paper-only in every mode; no auto-execution.
- SEBI-appropriate wording; tax figures are estimates, not tax advice.

## Commercial

Free now, freemium later — tier flags live in `lib/tiers.ts`, no billing,
no paywall, no accounts, no database. Paper state and rules live in the
browser's localStorage only.

## Run it

```bash
npm install
npm run build
npm start   # http://localhost:3000
```

The root URL (`/`) is the landing page; the app itself is at `/app`.
Deploy: `git push` (Git-linked to Vercel — auto-deploys).

## Tech

Next.js 16 + React 19 + TypeScript strict + Bootstrap 5.3.8. App shell,
toasts, dark mode, responsive, print-friendly.
