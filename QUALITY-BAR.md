# IndiaInvest quality bar — the good aspects, kept

This file is the permanent record of what is good about IndiaInvest and must
never be lost to a new fix. IndiaInvest is a facilitator tool, never
investment advice: signals only, paper-only. Every item is covered by the
regression suite (`tests/regression-checklist.md`,
`scripts/regression-smoke.mjs`), and no fix or update ships unless the
suite is green. Items marked **[phone]** cannot be verified without his
phone — they are never claimed verified by a code or live-site check alone.
Last updated: Dec 7, 2026.

Positioning (assessment Dec 2, 2026): **"Know what you own. Understand
what changes. See what matters."** Audience confirmed Dec 2, 08:10:
self-directed Indian retail investors. Objective confirmed the same day:
both — the best free product AND commercial potential.

## Never advice, never live (standing rules — never drop)

1. **Signals only, paper-only, never advice.** Everything is signals /
   screening results / hypothetical backtests. No broker is connected,
   no live order is ever placed, nothing auto-executes. (README;
   `lib/tiers.ts` holds tier flags only — no billing, no paywall, no
   accounts, no database.)
2. **Disclaimers on every page.** Signal, strategy, portfolio, compare
   and backtest views each carry the disclaimer: informational and
   educational only, not investment advice; past performance and
   backtests do not guarantee future results; paper trading only.
   (`app/app/page.tsx` Disclaimer components; `lib/i18n.ts`
   `disclaimerMain`.)
3. **Personal mode relaxes nothing about execution.** Personal mode is
   the default and is primarily for his own use; it relaxes only the
   tailoring of signals to his own holdings and goals — never the
   execution ban.
4. **Indian stocks only.** NSE and BSE exclusively — no US or Canadian
   stocks anywhere in it. Universe: 200 NSE stocks — NIFTY 50 (49
   names; Tata Motors out after its Oct 2025 demerger until the new
   Yahoo symbol is confirmed) + NIFTY Next 50 + liquid midcaps.
   (`lib/universe.ts`; README.)

## Data trust (never drop)

1. **Hard trust rule: never show a confident signal on thin or sample
   data.** If the feed fails and the app is in sample mode, or fewer
   than half the universe loaded (<100/200), signal cards are withheld;
   a partial load is labelled partial. (`lib/explain.ts`
   `signalsTrust`; Phase 1, live Dec 2.)
2. **Data stamps everywhere.** Every dataset carries its last-updated
   time, its source, and its depth (daily bars actually served, e.g.
   61/199). A labelled sample fallback is shown instead of fake live
   data when Yahoo is unreachable. (Phase 1, live Dec 2.)
3. **Breadth is real, from real bars.** Breadth was stuck at ~0% and
   was fixed Dec 2 to a score trend from real 2-year bars: 0.0% →
   30.7% (61/199) on the live fix.
4. **Zone wording is decided by actual distance, not by the zone
   label.** In-zone → "in"; within 3% of the zone edge →
   "just above/below by X%"; further → "X% above/below".
   (`lib/explain.ts` `NEAR_ZONE_PCT = 3`.) RELIANCE at ₹1,349.10 vs
   its supply zone ₹1,184–₹1,204.3 reads "12% above its supply zone",
   never "near". Reconciliation commit `d32a2d4` (Dec 2); confirmed
   live by the parent browser check Dec 2, 9:05 a.m. EST.
5. **Every pre-market value carries its time and basis.** GIFT Nifty
   vs NIFTY 50 close, GIFT vs its own previous close, per-chip as-of
   IST times and day-change bases (close dates and values) are all
   shown, so a move across loads is explainable, never a mystery.
   (Reconciliation commit `d32a2d4`; confirmed live Dec 2, 9:05 a.m.
   EST — GIFT 25,806.50 vs NIFTY close 25,670.00, 2 Dec 2026, chips
   with per-chip as-of times.)
6. **Methodology is published and agrees everywhere.** The engine, the
   methodology page, the stock detail view and Genie all state the same
   four weights — see "Scoring" below. The one real confusion hazard,
   the second weight set, is labelled as what it is: the Compare
   composite (see item 3 under Scoring). (Reconciliation commit
   `d32a2d4`; confirmed live Dec 2, 9:05 a.m. EST.)

## Scoring & methodology (never drop)

1. **Four weights, one set: Momentum 30 / Value 20 / Quality 20 /
   S&D setup 30.** Score 0–100. Published at Learn → "How scores
   work" in EN/TE/GU (`lib/i18n.ts` `methWeights`), in the engine
   (`lib/engine.ts` `scoreStock`), and in Genie (`lib/genie.ts`).
2. **Value is honest about what the free feed lacks.** The Yahoo v7
   quote endpoint 401s without auth, so P/E, dividend yield and market
   cap are unavailable from that feed; the value score is a price-based
   proxy (where the price sits in its 52-week range) and the UI says so
   — the missing half stays neutral, never guessed.
3. **Compare has its own composite, labelled as such.** Compare
   (2–4 stocks, 29 factors) blends Value 30 / Quality 25 / Momentum 25
   / S&D 20. The methodology page states this explicitly and the
   Compare footer is prefixed "Compare composite weights:" — the two
   weight sets must never be confused. (`lib/genie.ts`, `lib/i18n.ts`
   `methCompareNote`.)
4. **A research opportunity has a rule, not a feeling.** Score 45+,
   in a demand zone, and not in a downtrend. A score does NOT mean the
   company is good, cheap or safe — it knows nothing about profits,
   debt or management. Genie says this in plain words.
5. **Every stock explains itself.** Each stock carries a plain-English
   explanation: why it appears, what is attractive, what the warning
   signs are, and what to monitor. (Phase 1, live Dec 2; `lib/explain.ts`.)
6. **Backtests are labelled hypothetical and tested honestly.**
   Walk-forward on real 2-year daily bars from Yahoo Finance (tune on
   the first half, test on the unseen second half), with overfit
   flagging. A strategy that only works in-sample is flagged, not
   hidden. (README; `app/app/page.tsx` "Walk-forward testing, honestly".)

## Pre-market signal card (never drop)

1. **Verdict first, then reason, then supporting checks** — the answer
   in about 2 seconds. (User direction, Dec 2.)
2. **Fixed thresholds: ±0.5%.** GIFT Nifty move vs the previous NIFTY 50
   close: above +0.5% → gap-up, −0.5% to +0.5% → flat, below −0.5% →
   gap-down. (`lib/premarket.ts` `VERDICT_UP` / `VERDICT_DOWN`.)
3. **Leads the dashboard.** The card is the first thing on the
   dashboard. Fixed Dec 2, live the same day.
4. **At most 4 chips** (FII, VIX, Brent, US futures), coloured by what
   the move means for India — Brent up is red (costlier crude), VIX up
   is red (more fear) — not by the raw direction of the number.
   Refreshes every 10 minutes and again at 9:15:30 IST after the
   pre-open. (`components/PremarketCard.tsx`.)
5. **Futures basis is visible.** GIFT Nifty is a futures contract and
   normally trades at a small premium to the NIFTY 50 spot close; the
   expanded view shows GIFT vs its own previous close so nobody is
   misled by the basis.

## Genie — Talk only (never drop)

1. **Talk only: voice, no typing — inside the Genie panel.** User rule, Nov 29, 2026. Gemini
   Live first, browser-voice fallback. There is NO typing fallback: if
   no voice path works, Genie says so in plain words.
   (`components/Genie.tsx` header comment; no text input in the
   component.)
   **Exception (user-directed, Dec 8, 2026):** the Genie-first home
   screen has a small text input under the mic button. It feeds the
   SAME Genie pipeline as voice (Live `sendText` / browser
   `answerQuestion`), and Talk turns stay ephemeral. The panel itself
   stays voice-only.
   **Text delivery (Dec 8, 2026 fix, live-browser UAT HIGH):** a typed
   question shows at once as a pending user message and is never
   dropped silently — Live first, browser fallback the moment Live
   has definitively failed (no key / mic denied / unsupported) or no
   session appears in 10 s; the fallback needs no mic and waits for
   the data load to settle (≤25 s) so a stock question answers from
   real figures; if a live session holds it unsent for 60 s the panel
   says so with a retry. The answer card carries source label + a
   condensed 2–3-line summary + link cards.
2. **Talk is ephemeral.** Transcripts live in memory only for the
   session and are discarded when the session ends; every Talk starts
   fresh. (User rule, Nov 29; `components/Genie.tsx`.)
3. **Grounded in the app's own research, never invented.** Genie
   answers from the app's own research/curation and live app data
   (Screener.in fundamentals with source and as-of date, technicals,
   scores, zones); figures carry their source. If fundamentals are not
   loaded, the answer says so — it never invents them.
   (User rule, Nov 29; `lib/genie-live.ts` tool descriptions.)
4. **Trilingual: EN/TE/GU.** English, Telugu, Gujarati — same Talk
   path in all three.
5. **Live voice confirmed by his phone test Nov 29: "It's good".**
   His bar, unchanged since: live talk quality must be as good as
   Muse, ChatGPT or Claude voice. **[phone]** — only his phone test
   proves this; a deploy check never does.
6. **Free tier, session-capped.** Gemini Live $0 in EN/TE/GU; the
   client reconnects proactively at 9 minutes
   (`lib/genie-live.ts` `LIVE_MAX_SESSION_MS = 9 * 60 * 1000`), so
   a long Talk is handed over before any server session cap can cut
   it off. Paid cliff ~$0.84/mo at 60 min (Nov 29). The figure to
   tell the user is the 9-minute proactive reconnection — see
   "Session-cap figure (resolved)" below.

## Portfolio Health Monitor (never drop)

Dec 4, 2026 — assessment Priority 3 (§4 + §5). Lives in **My
Portfolio** (`phealth` view); no new top-level nav, no screen lost.

1. **One verdict per holding: strengthened / holding / weakened /
   cannot check.** Built from the thesis check (`lib/thesis.ts`),
   the Company Health overall, and the price move since the paper
   buy price. A thesis the user marked broken is always weakened.
   (`lib/portfolio-health.ts` `monitorPortfolioHealth`.)
2. **What changed since purchase is listed with numbers.** Price vs
   buy price (with buy date), score vs the thesis's recorded score,
   trend, zone position in the app's own zone wording (never "near"
   for a far price — `lib/explain.ts` `zonePosition`), and the top
   health concern. No starting score recorded → the view says so.
3. **A verdict is withheld on thin or sample data.** No live price,
   or the feed in sample mode → "Cannot check", never a confident
   call. Fundamentals not loaded → the health read is price-only
   and the view says so, per holding.
4. **Portfolio-level concentration is shown, not hidden.** Sector
   table (% of invested money per sector), largest holding and
   largest sector, weighted daily move (ATR), holdings in a
   downtrend, thesis counts, and the Risk Detector counts for the
   same portfolio. Empty paper portfolio → an empty state that
   points at Paper Trading, never a fake summary.

## Results Intelligence (never drop)

Dec 4, 2026 — assessment Priority 4 (§4). Lives in **Discover**
(`results` view); no new top-level nav, no screen lost.

1. **Real quarters only.** Latest / previous / year-ago quarter come
   from the Screener.in quarterly-results table (`#quarters`) on the
   same company page the fundamentals fetch already loads
   (`lib/fundamentals.ts` `parseQuarterly`, column-aligned so a
   missing cell can never shift a figure into the wrong quarter).
   Verified Dec 4 against the live RELIANCE page: Sep 2026 sales
   ₹1,72,408 cr, net profit ₹15,354 cr, OPM 13%, EPS ₹11.35.
2. **Improved / deteriorated / flat, with the numbers.** Sales, net
   profit, operating margin (percentage points) and EPS, each with
   quarter-on-quarter and year-on-year change. Year-on-year is the
   primary read; quarter-on-quarter only when no year-ago quarter
   exists — and the view says which basis it used.
3. **Expectations are never judged from this feed.** There are no
   analyst estimates in the free feed, so the feature says so in
   plain words (`RESULTS_EXPECTATIONS_NOTE`) instead of inventing a
   "beat/miss". The comparison is against the previous quarter and
   the same quarter last year.
4. **Unavailable means unavailable.** When the quarterly table
   cannot be loaded, the view says the results cannot be summarised
   and calls it a data gap — never a fabricated summary.
5. **What deserves attention is a list, not a call.** Margin
   squeeze (sales up, profit down), margin falls, sales/profit/EPS
   falls vs a year ago — each with its figure. Standalone figures;
   source (Screener.in) and as-of date on every analysis.

## Product shape — the five groups (never drop)

Nav cut Dec 2 (assessment §6; commit `bd8f276`): 10+ items → **5 groups,
no screen lost**. Every screen lives in exactly one group.
(`app/app/page.tsx` `NAV_GROUPS`.)

1. **Home** — dashboard, daily Today's Market Summary, market news, breadth.
2. **Discover** — signals, rankings, sectors (21), screens & flags.
3. **My Portfolio** — paper trading (virtual ₹10,00,000), Company
   Health, Risk Detector, Thesis Tracker, watchlists.
4. **AI Research** — research assistant on Genie Talk-only, Compare.
5. **Learn & Tools** — Learn (methodology, tax), backtest, no-code
   rule builder.

Phase 2 (live Dec 2, commit `5c0f371`): Company Health report
(`lib/health.ts`), Risk Detector (`lib/risk.ts`), Thesis Tracker
(`lib/thesis.ts`). Phase 3 (live Dec 2, commit `9a8a43e`): watchlists,
monitoring, alerts (`lib/watchlist.ts`). Phase 4 (live Dec 2, commit
`eb2f23b`): AI Research Assistant on Genie Talk-only. Dec 4: Portfolio
Health Monitor (`lib/portfolio-health.ts`, My Portfolio) and Results
Intelligence (`lib/results.ts` + quarterly parsing in
`lib/fundamentals.ts`, Discover) — the two remaining assessment
priorities (Priority 3 and 4, §4 + §5).

## Landing page — front door (Dec 6, 2026)

The root URL is a hero/landing page (W6 pattern: sticky nav, hero +
dual CTA, proof band, feature cards, how-it-works in 3 steps, free
note, closing CTA, minimal footer). The app itself lives at **/app**
(`app/app/page.tsx`) — unchanged screens, data, seed and entry flow;
the hero is only the front door, one click away via "Launch app".
Proof figures derive from the app's own constants (`UNIVERSE.length`,
`PAPER_START_CASH`), never hard-coded showcase numbers. The hero
carries the same facilitator-only stance and disclaimer (signals only,
paper-only, not investment advice, no broker, no live orders) and the
free note (no paywall, no billing). Entrance animation fades/slides
in and is disabled under `prefers-reduced-motion`. Covered by the
regression suite (`hero-*` static checks + `live-hero-cta` /
`live-app-200` live checks).

## Dashboard quality benchmark (standing rule — user, Dec 5, 2026)

The ChatGPT "Matter financial intelligence" dashboard
(`~/workspace/docketca/DOCKETCA-MATTER-PAGE-REVIEW.md`,
`~/workspace/docketca/DOCKETCA-FINANCIAL-INTELLIGENCE.md`) is the
quality bar for **every** screen, dashboard, report and transition in
this app: clean typography and hierarchy, generous spacing, restrained
colour (one accent + muted neutrals, colour never the only signal), a
visible value on every bar/segment, axes with units, every label fully
legible at 390px (no truncated labels, no dropped chart labels, no
clipped pills, no overflow), every figure computed live from the
underlying data (never hard-coded showcase numbers), smooth
transitions between screens and states. The DocketCA failure modes
must never appear here: filter chips truncating ("Rese…"), bar-chart
labels silently dropped, a status pill cut off at the right edge.

How this app meets it (audited Dec 5, 2026 — headless Chromium,
390px + desktop, all 17 views + stock-detail modal + Genie panel,
0 overflow/clipping findings; phone tap-through still owed, see
below):

1. **Nav chips scroll with full labels, never truncate.** The group
   row (`.mobile-nav`) and sub-nav (`.sub-nav`) are horizontally
   scrollable with complete labels — the benchmark's own prescribed
   fix for truncated chips. (`app/globals.css`.)
2. **Score bars always show their value.** Every `ScoreBar` renders
   "label — value/100" above the bar; sector cards, signal cards and
   health views all use it. No bare bar anywhere.
   (`app/app/page.tsx` `ScoreBar`.)
3. **Badges and pills always carry text.** Zone badges read
   "Demand Zone"/"Supply Zone" (short "Demand"/"Supply" on phones),
   verdict badges read "Stronger quarter"/"Weakened" etc., risk
   badges read "High"/"Medium"/"Low" — colour is never the only
   signal.
4. **Tables fit 390px or hide cleanly.** Top-20 hides Demand zone +
   Compare below `md` and shortens the Risk:Reward header to "R:R";
   Rankings hides Company, Sector, Cap, RSI, Div. yield, Compare
   below `md` (and the rank #); the journal hides its Note and Value
   columns below `md` and keeps its date on one line; Paper positions
   hide Avg price below `md`; Screens and Flags hide Compare below
   `md`; Watchlists hide Score + RSI below `md` and shorten the zone
   badge. Rankings, Paper, Journal and Watchlists also use the
   `.table-mobile-compact` phone style (0.85rem, tighter padding).
   All columns return on desktop; hidden data stays one tap away in
   the stock-detail modal. Empty-state rows use `colSpan` clamped by
   the browser — verified, no overflow. (`app/app/page.tsx`,
   `app/globals.css`; checks `benchmark-top20-mobile`,
   `benchmark-rankings-mobile`, `benchmark-journal-nowrap`,
   `benchmark-tables-compact`, `benchmark-screens-mobile`,
   `benchmark-positions-mobile`, `benchmark-journal-value`,
   `benchmark-watchlists-mobile`.)
5. **Values never split from their units.** Results table cells are
   `text-nowrap`, so "₹1,72,408 cr" stays on one line; the same rule
   applies to QoQ/YoY cells. (Check `benchmark-results-nowrap`.)
6. **Every chart carries visible values.** The pre-market 5-day
   GIFT sparkline shows its live start → end values under the line,
   computed from the same points; the GIFT price, move and basis sit
   above it. (Check `benchmark-premarket-chart-values`.)
7. **Labels are exact, never doubled.** EN `stopLoss` is "Stop-loss"
   (it once read "Stop-loss (Stop-loss)"). TE/GU keep the
   transliteration + "(Stop-loss)" form, which is intentional.
   (Check `benchmark-stoploss-en`.)
8. **Tax estimate stacks on phones.** STCG/LTCG/STT/total are one
   per row below `sm`, two-across on `sm`, four-across on desktop.
   (Check `benchmark-tax-stacks`.)
9. **View switches animate.** `.app-content > div` fades/slides in
   (0.22s) on mount — every group/view change — and the animation is
   disabled under `prefers-reduced-motion`. (Check
   `benchmark-view-transition`.)
10. **Figures are computed, never showcased.** No hard-coded price,
    quarter or score figure exists in `app/`, `lib/` or
    `components/`; RELIANCE Sep 2026 (sales ₹1,72,408 cr, net profit
    ₹15,354 cr, OPM 13%, EPS ₹11.35) renders from the live
    Screener.in quarterly table. Disclaimers stay on every page.

Accepted patterns (not gaps): the **Compare** factor table and the
**Portfolio Health concentration** table scroll horizontally by
design — a 2–4 stock side-by-side comparison cannot fit 390px
without dropping a stock; every value is reachable by swipe and no
pill is clipped. The **mobile nav / sub-nav** scrolls by design
(see item 1). Upstream feed failures (Yahoo 401, Screener 502,
news 503) are labelled honestly ("unavailable", "partial") and never
rendered as fake data.

**[phone]** — the benchmark's final proof is his phone: tap through
dashboard → signals → rankings → results (RELIANCE) → paper →
Portfolio Health at 390px and confirm nothing clips, every table
reads fully, and the view change feels smooth.

Paper trading keeps its shape: virtual ₹10,00,000, paper buys/sells,
holdings, trade journal, GTT-style triggers (target + stop, checked on
refresh), basket paper-buy, no-code rule builder, P&L with Indian tax
estimates (STCG 20%, LTCG 12.5% above ₹1.25 lakh/year, STT 0.1%
delivery, +4% cess) labelled informational only. Language toggle
EN/TE/GU in the header, persisted in localStorage; tickers, names and
numbers stay as-is.

## Design-system pilot (Dec 6–7, 2026 — MERGED to `main`, live in production)

Presentation only: shared tokens + registry components on Dashboard,
Portfolio Health and Results Intelligence; no new feature, metric or
behaviour. Canonical system in `~/workspace/design-system/`
(`PROPOSAL.md`, `tokens.json`, `pilot-QA-REPORT.md`).

- **QA fix round applied (commit `cb802df`, verified live Dec 7 on a
  local production build):** B1 — QoQ bridge uses the real
  previous-quarter net profit from
  `fund.quarterly.prevQuarter.netProfitCr` (RELIANCE Jun 2026
  **₹13,272 cr**, was back-derived ₹13,271 cr); B2 — light
  `--text-muted` `#8a94a6` → `#5b6577`, **5.88:1** on white (was
  3.06:1); O1 — dead `BarList` import removed from
  `app/app/page.tsx`; O3 — `NumberTicker` counts up once only, on the
  first value change after mount; later value changes render
  instantly (decision recorded in design-system
  `docs/COMPONENTS.md` + `CHANGELOG.md` 0.1.1).
- **TE/GU complete (Dec 7):** `reduceMotion` → TE "కదలిక తగ్గించండి",
  GU "ગતિ ઘટાડો"; `resultsBridge` → TE "నికర లాభం — మునుపటి
  త్రైమాసికం నుండి తాజా త్రైమాసికం వరకు", GU "ચોખ્ખો નફો — અગાઉના
  ત્રિમાસિકથી નવીનતમ". Verified live in Telugu and Gujarati: both
  labels render translated, no raw-key leak, no blank.
- **Regression green Dec 7:** static `SKIP_LIVE=1` **76/76**; live
  against a local production server **83/83**.
- **Figures byte-identical to `main` (same seed, same time, Dec 7):**
  Dashboard KPIs NIFTY ₹25,921 / SENSEX ₹84,200 / Bank ₹64,266 /
  IT ₹34,444; Portfolio totals ₹10,51,151 / invested ₹51,151 / cash
  ₹10,00,000 (IT ₹37,761, Energy ₹13,390); Results RELIANCE Sales
  ₹1,72,408 cr +5.4%/+36.5%, Net profit ₹15,354 cr +15.7%/+68.2%,
  OPM 13% +1pp/+2pp, EPS ₹11.35 +15.7%/+68.1%. (Totals differ from
  the QA report's Dec 6 snapshot — ₹10,49,572 / ₹49,572 — only
  because live prices moved; pilot and main match each other at the
  same moment. The only figure difference between pilot and main is
  the B1 bridge correction.)
- **Merged + live (Dec 7, ~5:46 p.m. EST):** independent QA re-run
  (report `~/workspace/design-system/pilot-QA-REPORT-RERUN.md`) said
  **SHIP** — regression 76/76 static, 83/83 live; B1/B2/O1/O3
  re-proven; TE/GU verified; figures identical to `main`. Merged
  `design-system-pilot` into `main` (fast-forward, commit
  `07aa605`, pushed to origin). Production deployment
  `dpl_8crJwnhuaq7X1ggS9sz3LjhzNp34` READY, commit
  `07aa605187bcb636f69ac84d8a233db15cc4f918`, verified live on
  https://indiainvest.vercel.app (`/app` returns 200, "Reduce
  motion" present). User gave advance approval for the full
  completion run (Dec 7).
- **Still open:** his phone test (QA items 7 and 13) is still owed
  before the pilot is called done; no rollout to any other app
  (separate decision for the user).

## Honest limits (recorded, not hidden — a fix must not pretend them away)

- Yahoo v7 quote 401s without auth: no P/E, dividend yield or market
  cap from that feed. Screener.in supplies fundamentals.
- EV/EBITDA, analyst ratings, PCR, FII/DII still unavailable.
- Tata Motors out of the NIFTY 50 basket (Oct 2025 demerger — 49 names)
  until the new Yahoo symbol is confirmed.
- First-load fundamentals take ~60s.
- The five-factor methodology text the Dec 2 live check reported was
  never found in the repo, git history or live chunks — the real hazard
  was the second (Compare) weight set, now labelled (see Data trust 6).
  Do not re-raise the five-factor text as a live bug without new
  evidence.

## Still needs his phone test **[phone]**

- Genie research voice (Phase 4 answers spoken back, grounded in live
  app data).
- Thesis wizard swipe.
- Alerts firing for real (watchlist/monitoring alerts, Phase 3).
- Portfolio Health Monitor: a real paper holding shows the right
  verdict and the right "what changed" lines (price vs buy price,
  score vs thesis, trend, zone).
- Results Intelligence: a known stock (e.g. RELIANCE) shows the
  latest quarter with the right QoQ/YoY figures, and a stock with
  no quarterly table says so plainly.
- Dashboard quality benchmark (Dec 5): tap through dashboard →
  signals → rankings → results (RELIANCE) → paper → Portfolio
  Health at 390px — confirm nothing clips, every table reads fully,
  and the view change feels smooth.

## Session-cap figure (resolved Dec 4, 2026)

Verified in code: the client reconnects proactively at **9 minutes**
(`LIVE_MAX_SESSION_MS = 9 * 60 * 1000` in `lib/genie-live.ts`), and
the ephemeral Live token itself is minted with a 30-minute expiry
(`app/api/genie-live-token/route.ts`). **No 15-minute server session
cap exists anywhere in the codebase** — the 15-min figure recorded
in MEMORY (Nov 29) has no source in code and must not be stated to
the user. The correct thing to tell him: Talk reconnects itself
before 9 minutes, so a long conversation is handed over, not cut
off. If Google ever documents a server session cap, record the
source here before quoting it.

## Open notes (not blockers)
- The assessment (Dec 2) also recommended renaming "Today's Buy
  Signals" to "Research Opportunities" and "Analyst Take" to "Market
  Brief", and a SEBI-specialist review of the business model and
  presentation. The signals rename was already done Dec 2 in Phase 1
  (commit 3d52ad0; `lib/i18n.ts` `todaysSignals` / `navSignals` =
  "Research Opportunities" — verified in git Dec 4); only the
  "Analyst Take" rename was done Dec 24, 2026 as "Today's Market
  Summary" (EN/TE/GU panel, Genie/Talk copy; old name kept only as a
  Genie intent alias; regression-pinned in
  `scripts/regression-smoke.mjs`) — Preview-only until separately
  approved for promotion. The SEBI-specialist review remains owed.
  Do not re-flag either rename as undone or as a regression.

## Process rule (user, Dec 3 — applies to ALL products)

New fixes must never compromise the basics. Regression test cases run
after EACH fix or any update to hold the good aspects above. The suite
is the gate: **no fix or update ships unless the regression suite is
green.** Run it with:

```bash
npm run test:regression   # static invariants + live smoke check
```

Phone-test items are checked by him on his phone and recorded in
`tests/regression-checklist.md` — never marked green from a deploy
check alone.

## CSP nonce (Dec 25, 2026, Preview only)

CSP lives in `proxy.ts` with a per-request nonce: script-src/style-src
carry `'nonce-…' 'strict-dynamic'` (plus `'wasm-unsafe-eval'` for
Draco), no `'unsafe-inline'`; only the narrow
`style-src-attr 'unsafe-inline'` remains for React style attributes —
it does not permit injected `<style>` elements. The inline theme
script in `app/layout.tsx` carries the nonce; reading `headers()` in
the root layout keeps pages dynamic so Next stamps nonce attrs (a
prerendered shell would be blocked). Probes:
`scripts/csp-nonce.test.mjs` + `scripts/security-audit.test.mjs`
(static + live). Residual: Chromium logs an unrecognized-directive
warning for `worklet-src` (pre-existing; `worker-src blob:` covers
the AudioWorklet). Preview-only until separately approved.
